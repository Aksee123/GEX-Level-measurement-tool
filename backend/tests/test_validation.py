"""validate_snapshot: hand-written cases ported from the v1 TS tests, plus Python-specific traps, plus golden parity."""

from __future__ import annotations

import copy
import json
import math
from typing import Any

import pytest
from parity import load_fixture, load_golden

from gex_engine.models import ValidatedSnapshot, ValidationFailure
from gex_engine.validation import is_valid_iso_time, is_valid_ymd, validate_snapshot

MISSING = object()  # stands for a key that is absent (TS `undefined`)

GOOD_ROW: dict[str, Any] = {"expiration": "2026-12-18", "optionType": "call", "strike": 6000, "openInterest": 100, "gamma": 0.002}
ES_FUT: dict[str, Any] = {"symbol": "ES", "contract": "ESZ6", "price": 6035, "timestamp": "2026-12-02T16:00:00-05:00"}


def base() -> dict[str, Any]:
    """A small, hand-written, valid snapshot. Each test mutates its own copy."""
    return {
        "schemaVersion": 1,
        "synthetic": True,
        "source": "SYNTHETIC unit-test snapshot. Not market data.",
        "underlying": "SPX",
        "tradingDate": "2026-12-02",
        "snapshotTime": "2026-12-02T16:00:00-05:00",
        "underlyingPrice": 6000,
        "riskFreeRate": 0.04,
        "dividendYield": 0.013,
        "defaultMultiplier": 100,
        "futures": dict(ES_FUT),
        "options": [
            {"expiration": "2026-12-18", "optionType": "call", "strike": 6000, "openInterest": 100, "gamma": 0.002,
             "impliedVolatility": 0.15},
            {"expiration": "2026-12-18", "optionType": "put", "strike": 6000, "openInterest": 200, "gamma": 0.002,
             "impliedVolatility": 0.15},
            {"expiration": "2026-12-18", "optionType": "call", "strike": 6100, "openInterest": 0, "gamma": 0.001},
        ],
    }


def patched(d: dict[str, Any], **patch: Any) -> dict[str, Any]:
    out = copy.deepcopy(d)
    for k, v in patch.items():
        if v is MISSING:
            out.pop(k, None)
        else:
            out[k] = v
    return out


def with_rows(rows: list[Any]) -> dict[str, Any]:
    return patched(base(), options=rows)


def row(**patch: Any) -> dict[str, Any]:
    return patched(GOOD_ROW, **patch)


def ok(outcome: ValidatedSnapshot | ValidationFailure) -> ValidatedSnapshot:
    assert isinstance(outcome, ValidatedSnapshot), f"expected ok, got {outcome}"
    return outcome


def fatal(outcome: ValidatedSnapshot | ValidationFailure) -> ValidationFailure:
    assert isinstance(outcome, ValidationFailure), "expected a fatal outcome"
    return outcome


def keys(s: ValidatedSnapshot | ValidationFailure) -> list[tuple[int | None, str, str]]:
    return [(i.index, i.field, i.severity) for i in s.issues]


# ---------------------------------------------------------------------------
# Happy path
# ---------------------------------------------------------------------------


def test_accepts_valid_snapshot_and_builds_records():
    s = ok(validate_snapshot(base()))
    assert (s.accepted_count, s.rejected_count, s.issues) == (3, 0, [])
    assert s.meta.underlying == "SPX" and s.meta.trading_date == "2026-12-02"
    assert s.meta.underlying_price == 6000 and s.meta.synthetic is True
    assert s.futures is not None and (s.futures.symbol, s.futures.contract, s.futures.price) == ("ES", "ESZ6", 6035)
    r0 = s.records[0]
    assert (r0.option_type, r0.strike, r0.open_interest, r0.gamma, r0.multiplier) == ("call", 6000, 100, 0.002, 100)
    assert r0.implied_volatility == 0.15 and r0.underlying_price == 6000
    assert s.records[2].implied_volatility is None  # no IV in the input: none made up


def test_keeps_zero_oi_and_expiration_equal_to_trading_date():
    s = ok(validate_snapshot(with_rows([row(openInterest=0, expiration="2026-12-02")])))
    assert s.accepted_count == 1 and s.records[0].open_interest == 0


def test_row_multiplier_used_when_present_default_when_missing_or_null():
    s = ok(validate_snapshot(with_rows([row(multiplier=50), row(strike=6050), row(strike=6100, multiplier=None)])))
    assert [r.multiplier for r in s.records] == [50, 100, 100]


def test_accepts_ndx_with_nq_futures():
    fut = {"symbol": "NQ", "contract": "NQZ6", "price": 21150, "timestamp": "2026-12-02T16:00:00-05:00"}
    s = ok(validate_snapshot(patched(base(), underlying="NDX", futures=fut)))
    assert s.meta.underlying == "NDX" and s.futures is not None and s.futures.symbol == "NQ"


def test_underlying_is_trimmed_and_upper_cased():
    assert ok(validate_snapshot(patched(base(), underlying=" spx "))).meta.underlying == "SPX"


# ---------------------------------------------------------------------------
# Fatal codes
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("raw", [None, [], "hello", 0, True])
def test_not_an_object_is_invalid_snapshot(raw):
    out = fatal(validate_snapshot(raw))
    assert out.code == "INVALID_SNAPSHOT" and keys(out) == [(None, "snapshot", "error")]


@pytest.mark.parametrize(
    "field, value",
    [
        ("schemaVersion", 2),
        ("schemaVersion", MISSING),
        ("schemaVersion", True),  # bool is an int in Python; must not pass as 1
        ("schemaVersion", "1"),
        ("underlying", MISSING),
        ("underlying", "  "),
        ("tradingDate", "2026/12/02"),
        ("tradingDate", "2026-02-30"),
        ("tradingDate", "2026-12-02\n"),  # Python `$` would accept a trailing newline
        ("tradingDate", MISSING),
        ("snapshotTime", "not a time"),
        ("snapshotTime", "2026-12-02T16:00:00"),  # no offset: ambiguous
        ("snapshotTime", 1733173200000),
        ("underlyingPrice", 0),
        ("underlyingPrice", -1),
        ("underlyingPrice", "6000"),
        ("underlyingPrice", math.nan),
        ("underlyingPrice", True),
        ("riskFreeRate", math.inf),
        ("riskFreeRate", None),
        ("riskFreeRate", False),
        ("dividendYield", "0.01"),
        ("defaultMultiplier", 0),
        ("defaultMultiplier", MISSING),
        ("synthetic", "yes"),
        ("synthetic", 1),
        ("source", ""),
        ("source", "   "),
        ("options", "rows"),
        ("options", MISSING),
    ],
)
def test_bad_header_is_invalid_snapshot(field, value):
    out = fatal(validate_snapshot(patched(base(), **{field: value})))
    assert out.code == "INVALID_SNAPSHOT"
    assert keys(out)[-1] == (None, field, "error")


@pytest.mark.parametrize("sym", ["SPY", "RUT", "ES"])
def test_unsupported_symbol(sym):
    out = fatal(validate_snapshot(patched(base(), underlying=sym)))
    assert out.code == "UNSUPPORTED_SYMBOL" and keys(out) == [(None, "underlying", "error")]


def test_zero_accepted_rows_is_no_valid_records_and_keeps_row_issues():
    out = fatal(validate_snapshot(with_rows([row(gamma=None), row(strike=0)])))
    assert out.code == "NO_VALID_RECORDS"
    assert keys(out) == [(0, "gamma", "error"), (1, "strike", "error"), (None, "options", "error")]


def test_empty_options_is_no_valid_records():
    assert fatal(validate_snapshot(with_rows([]))).code == "NO_VALID_RECORDS"


def test_no_valid_records_keeps_futures_warning():
    out = fatal(validate_snapshot(patched(base(), futures=MISSING, options=[])))
    assert keys(out) == [(None, "futures", "warning"), (None, "options", "error")]


# ---------------------------------------------------------------------------
# Row rejections
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "patch, field",
    [
        ({"expiration": "12/18/2026"}, "expiration"),
        ({"expiration": "2026-12-32"}, "expiration"),
        ({"expiration": None}, "expiration"),
        ({"expiration": "2026-12-01"}, "expiration"),  # before tradingDate
        ({"optionType": "X"}, "optionType"),
        ({"optionType": MISSING}, "optionType"),
        ({"optionType": 1}, "optionType"),
        ({"strike": 0}, "strike"),
        ({"strike": -5}, "strike"),
        ({"strike": "abc"}, "strike"),
        ({"strike": True}, "strike"),  # bool-as-number
        ({"openInterest": -10}, "openInterest"),
        ({"openInterest": math.nan}, "openInterest"),
        ({"openInterest": "10"}, "openInterest"),
        ({"openInterest": True}, "openInterest"),  # bool-as-number
        ({"openInterest": 10**400}, "openInterest"),  # overflows a double: not finite, as in JS
        ({"gamma": None}, "gamma"),
        ({"gamma": -0.001}, "gamma"),
        ({"gamma": math.inf}, "gamma"),
        ({"gamma": math.nan}, "gamma"),
        ({"gamma": False}, "gamma"),
        ({"multiplier": 0}, "multiplier"),
        ({"multiplier": -100}, "multiplier"),
        ({"multiplier": "x"}, "multiplier"),
        ({"multiplier": True}, "multiplier"),
    ],
)
def test_rejects_bad_row(patch, field):
    s = ok(validate_snapshot(with_rows([GOOD_ROW, row(**{"strike": 6050, **patch})])))
    assert (s.accepted_count, s.rejected_count) == (1, 1)
    assert keys(s) == [(1, field, "error")]


def test_rejects_row_that_is_not_an_object():
    s = ok(validate_snapshot(with_rows([GOOD_ROW, 42, None])))
    assert s.rejected_count == 2
    assert keys(s) == [(1, "row", "error"), (2, "row", "error")]


def test_reports_every_problem_but_counts_row_once_errors_before_warnings():
    s = ok(validate_snapshot(with_rows([GOOD_ROW, row(strike=0, gamma=None, impliedVolatility=9, openInterest=1.5)])))
    assert s.rejected_count == 1
    assert keys(s) == [
        (1, "strike", "error"),
        (1, "gamma", "error"),
        (1, "openInterest", "warning"),
        (1, "impliedVolatility", "warning"),
    ]


def test_nan_from_json_loads_is_rejected():
    raw = json.loads('{"x": [NaN, Infinity]}')["x"]
    s = ok(validate_snapshot(with_rows([GOOD_ROW, row(strike=6050, gamma=raw[0]), row(strike=6100, openInterest=raw[1])])))
    assert keys(s) == [(1, "gamma", "error"), (2, "openInterest", "error")]


# ---------------------------------------------------------------------------
# Duplicates
# ---------------------------------------------------------------------------


def test_keeps_first_duplicate_and_normalizes_before_comparing():
    s = ok(
        validate_snapshot(
            with_rows(
                [
                    row(openInterest=1),
                    row(openInterest=2),
                    row(optionType="C", openInterest=3),  # same key after normalization
                    row(optionType="put", openInterest=4),  # different type: not a duplicate
                    row(strike=6000.0, openInterest=5),  # 6000.0 == 6000: same key, as in JS
                ]
            )
        )
    )
    assert [r.open_interest for r in s.records] == [1, 4]
    assert s.rejected_count == 3
    assert keys(s) == [(1, "duplicate", "error"), (2, "duplicate", "error"), (4, "duplicate", "error")]


def test_invalid_row_does_not_claim_key():
    s = ok(validate_snapshot(with_rows([row(gamma=None), row(openInterest=7)])))
    assert [r.open_interest for r in s.records] == [7]
    assert keys(s) == [(0, "gamma", "error")]


def test_duplicate_keeps_its_warnings_after_the_duplicate_issue():
    s = ok(validate_snapshot(with_rows([GOOD_ROW, row(openInterest=2.5)])))
    assert keys(s) == [(1, "duplicate", "error"), (1, "openInterest", "warning")]


# ---------------------------------------------------------------------------
# Normalization and warnings
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "raw, expected",
    [("C", "call"), ("c", "call"), ("Call", "call"), ("CALL", "call"), (" call ", "call"),
     ("P", "put"), ("p", "put"), ("Put", "put"), ("PUT", "put"), ("\tput\n", "put")],
)
def test_normalizes_option_type(raw, expected):
    assert ok(validate_snapshot(with_rows([row(optionType=raw)]))).records[0].option_type == expected


@pytest.mark.parametrize("iv", [0, -0.2, 5.01, "0.2", math.nan, math.inf, True])
def test_drops_bad_iv_with_warning_and_keeps_row(iv):
    s = ok(validate_snapshot(with_rows([row(impliedVolatility=iv)])))
    assert s.accepted_count == 1 and s.records[0].implied_volatility is None
    assert keys(s) == [(0, "impliedVolatility", "warning")]


def test_null_iv_is_absent_not_a_warning():
    s = ok(validate_snapshot(with_rows([row(impliedVolatility=None)])))
    assert s.issues == [] and s.records[0].implied_volatility is None


def test_keeps_iv_of_exactly_5():
    s = ok(validate_snapshot(with_rows([row(impliedVolatility=5)])))
    assert s.records[0].implied_volatility == 5 and s.issues == []


def test_non_integer_oi_is_accepted_with_warning():
    s = ok(validate_snapshot(with_rows([row(openInterest=10.5)])))
    assert s.records[0].open_interest == 10.5
    assert keys(s) == [(0, "openInterest", "warning")]


def test_integer_valued_float_oi_has_no_warning():
    assert ok(validate_snapshot(with_rows([row(openInterest=10.0)]))).issues == []


# ---------------------------------------------------------------------------
# Futures
# ---------------------------------------------------------------------------


def test_futures_null_is_none_without_issue():
    s = ok(validate_snapshot(patched(base(), futures=None)))
    assert s.futures is None and s.issues == []


@pytest.mark.parametrize(
    "futures, field",
    [
        (MISSING, "futures"),
        ("ESZ6", "futures"),
        ([ES_FUT], "futures"),
        ({**ES_FUT, "symbol": "NQ"}, "futures.symbol"),
        ({**ES_FUT, "symbol": None}, "futures.symbol"),
        ({**ES_FUT, "contract": ""}, "futures.contract"),
        ({**ES_FUT, "contract": 5}, "futures.contract"),
        ({**ES_FUT, "price": 0}, "futures.price"),
        ({**ES_FUT, "price": "6035"}, "futures.price"),
        ({**ES_FUT, "price": True}, "futures.price"),
        ({**ES_FUT, "price": math.nan}, "futures.price"),
        ({**ES_FUT, "timestamp": "yesterday"}, "futures.timestamp"),
        ({**ES_FUT, "timestamp": "2026-12-02T16:00:00"}, "futures.timestamp"),
    ],
)
def test_invalid_futures_becomes_none_with_warning(futures, field):
    s = ok(validate_snapshot(patched(base(), futures=futures)))
    assert s.futures is None and s.accepted_count == 3
    assert keys(s) == [(None, field, "warning")]


def test_futures_contract_is_trimmed_and_stale_timestamp_kept():
    s = ok(validate_snapshot(patched(base(), futures={**ES_FUT, "contract": " ESZ6 ", "timestamp": "2026-12-02T15:00:00-05:00"})))
    assert s.futures is not None and s.futures.contract == "ESZ6"
    assert s.futures.timestamp == "2026-12-02T15:00:00-05:00" and s.issues == []


# ---------------------------------------------------------------------------
# Date / time helpers (behaviour checked against JS Date in node)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "value, expected",
    [("2024-02-29", True), ("2026-02-29", False), ("2026-12-32", False), ("0100-01-01", True),
     ("0099-01-01", False), ("2026-1-01", False), ("２０２６-01-01", False), (20261202, False)],
)
def test_is_valid_ymd(value, expected):
    assert is_valid_ymd(value) is expected


@pytest.mark.parametrize(
    "value, expected",
    [
        ("2026-12-02T16:00:00-05:00", True),
        ("2026-12-02T21:00Z", True),
        ("2026-12-02T21:00:00.123456789Z", True),
        ("2026-02-30T10:00Z", True),  # JS Date.parse rolls this over instead of failing
        ("2026-02-32T10:00Z", False),
        ("2026-01-01T24:00Z", True),
        ("2026-01-01T24:00:01Z", False),
        ("2026-01-01T10:60Z", False),
        ("2026-01-01T23:59:60Z", False),
        ("2026-13-01T10:00Z", False),
        ("2026-01-01T10:00+23:59", True),
        ("2026-01-01T10:00+24:00", False),
        ("2026-12-02T16:00:00", False),
        ("2026-12-02 16:00:00Z", False),
        (None, False),
    ],
)
def test_is_valid_iso_time(value, expected):
    assert is_valid_iso_time(value) is expected


# ---------------------------------------------------------------------------
# Never raises
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "raw", [None, 0, True, {"schemaVersion": 1}, {**base(), "options": [None, [], "x"]}, {**base(), "futures": 3}]
)
def test_never_raises(raw):
    assert isinstance(validate_snapshot(raw), (ValidatedSnapshot, ValidationFailure))


# ---------------------------------------------------------------------------
# Golden parity (v1 TS engine output on the same fixtures)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["SPX_2026-12-01", "SPX_2026-12-02", "NDX_2026-12-01", "NDX_2026-12-02"])
def test_golden_validation(name):
    golden = load_golden(name)["validation"]
    s = ok(validate_snapshot(load_fixture(name)))
    assert s.accepted_count == golden["accepted"]
    assert s.rejected_count == golden["rejected"]
    assert keys(s) == [(i["index"], i["field"], i["severity"]) for i in golden["issues"]]
