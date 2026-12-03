"""OWNER: B1. Port of reference/ts-engine/src/data/validation/validateSnapshot.ts.

Validates an untrusted parsed-JSON snapshot and normalizes it. Bad rows are
rejected with issues; a bad header is a fatal INVALID_SNAPSHOT; zero accepted
rows is NO_VALID_RECORDS; a symbol other than SPX/NDX is UNSUPPORTED_SYMBOL.
Never raises for bad data.

Python traps handled here: bool is an int subclass (True must not pass a number
check) and json.loads can produce NaN / Infinity (treated as not finite).
"""

from __future__ import annotations

import json
import math
import re
from datetime import date
from typing import Any, Literal, cast

from .models import (
    INSTRUMENT_MAP,
    SUPPORTED_UNDERLYINGS,
    FuturesReference,
    OptionRecord,
    OptionType,
    SnapshotMeta,
    Underlying,
    ValidatedSnapshot,
    ValidationFailure,
    ValidationIssue,
)

_YMD = re.compile(r"(\d{4})-(\d{2})-(\d{2})", re.ASCII)
# ISO 8601 date-time with an explicit offset (Z or +hh:mm). A time without offset is ambiguous.
_ISO_WITH_OFFSET = re.compile(
    r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-](\d{2}):(\d{2}))",
    re.ASCII,
)
# Implied volatility outside (0, IV_MAX] is treated as unusable (same constant as the TS engine).
IV_MAX = 5.0

FatalCode = Literal["INVALID_SNAPSHOT", "NO_VALID_RECORDS", "UNSUPPORTED_SYMBOL"]


# ---------------------------------------------------------------------------
# Primitive checks
# ---------------------------------------------------------------------------


def is_finite_number(value: object) -> bool:
    """JS `typeof x === "number" && Number.isFinite(x)`. bool is not a number; huge ints overflow to not finite."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(float(value))
    except OverflowError:
        return False


def is_valid_ymd(value: object) -> bool:
    """YYYY-MM-DD that is also a real calendar date (rejects 2026-02-30).

    Matches the TS check exactly: Date.UTC maps years 0..99 to 1900..1999, so
    those years never round-trip there and are rejected here too.
    """
    if not isinstance(value, str):
        return False
    m = _YMD.fullmatch(value)
    if m is None:
        return False
    y, mo, d = (int(g) for g in m.groups())
    if y < 100:
        return False
    try:
        date(y, mo, d)
    except ValueError:
        return False
    return True


def is_valid_iso_time(value: object) -> bool:
    """ISO time with an offset that JS Date.parse accepts (V8 rules: day 1..31 in any month, 24:00 allowed)."""
    if not isinstance(value, str):
        return False
    m = _ISO_WITH_OFFSET.fullmatch(value)
    if m is None:
        return False
    _, mo, d, hh, mm, ss, frac, _, oh, om = m.groups()
    month, day, hour, minute = int(mo), int(d), int(hh), int(mm)
    second = int(ss) if ss is not None else 0
    if not (1 <= month <= 12 and 1 <= day <= 31 and minute <= 59 and second <= 59):
        return False
    if hour > 24 or (hour == 24 and (minute != 0 or second != 0 or (frac is not None and int(frac) != 0))):
        return False
    if oh is not None and (int(oh) > 23 or int(om) > 59):
        return False
    return True


def normalize_option_type(value: object) -> OptionType | None:
    """Accepts call/put/C/P in any case, with surrounding spaces."""
    if not isinstance(value, str):
        return None
    v = value.strip().lower()
    if v in ("c", "call"):
        return "call"
    if v in ("p", "put"):
        return "put"
    return None


def _show(value: object) -> str:
    """Rough equivalent of the TS `show` for messages (message text is not part of the contract)."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    try:
        return json.dumps(value)
    except (TypeError, ValueError):
        return str(value)


def _is_present(row: dict[str, Any], key: str) -> bool:
    return row.get(key) is not None


def _fatal(code: FatalCode, field: str, message: str, issues: list[ValidationIssue] | None = None) -> ValidationFailure:
    return ValidationFailure(
        code=code,
        message=message,
        issues=[*(issues or []), ValidationIssue(index=None, field=field, message=message, severity="error")],
    )


def _issue(index: int | None, field: str, message: str, severity: Literal["error", "warning"]) -> ValidationIssue:
    return ValidationIssue(index=index, field=field, message=message, severity=severity)


# ---------------------------------------------------------------------------
# Snapshot
# ---------------------------------------------------------------------------


def validate_snapshot(raw: object) -> ValidatedSnapshot | ValidationFailure:
    """Validate an untrusted parsed-JSON snapshot. Never raises for bad data."""
    # ---- Snapshot header (fatal) -------------------------------------------
    if not isinstance(raw, dict):
        return _fatal("INVALID_SNAPSHOT", "snapshot", "Snapshot is not a JSON object.")
    h: dict[str, Any] = raw

    sv = h.get("schemaVersion")
    if isinstance(sv, bool) or not isinstance(sv, (int, float)) or sv != 1:
        return _fatal("INVALID_SNAPSHOT", "schemaVersion", f"Unsupported schemaVersion {_show(sv)}, expected 1.")

    und = h.get("underlying")
    if not isinstance(und, str) or und.strip() == "":
        return _fatal("INVALID_SNAPSHOT", "underlying", "Missing underlying symbol.")
    underlying_raw = und.strip().upper()
    if underlying_raw not in SUPPORTED_UNDERLYINGS:
        return _fatal(
            "UNSUPPORTED_SYMBOL",
            "underlying",
            f"Unsupported underlying {_show(und)}. Supported: {', '.join(SUPPORTED_UNDERLYINGS)}.",
        )
    underlying = cast(Underlying, underlying_raw)

    trading_date = h.get("tradingDate")
    if not is_valid_ymd(trading_date):
        return _fatal("INVALID_SNAPSHOT", "tradingDate", f"tradingDate {_show(trading_date)} is not a valid YYYY-MM-DD date.")
    snapshot_time = h.get("snapshotTime")
    if not is_valid_iso_time(snapshot_time):
        return _fatal(
            "INVALID_SNAPSHOT",
            "snapshotTime",
            f"snapshotTime {_show(snapshot_time)} is not an ISO 8601 time with an offset.",
        )
    underlying_price = h.get("underlyingPrice")
    if not is_finite_number(underlying_price) or underlying_price <= 0:
        return _fatal(
            "INVALID_SNAPSHOT", "underlyingPrice", f"underlyingPrice {_show(underlying_price)} must be a finite number > 0."
        )
    risk_free_rate = h.get("riskFreeRate")
    if not is_finite_number(risk_free_rate):
        return _fatal("INVALID_SNAPSHOT", "riskFreeRate", f"riskFreeRate {_show(risk_free_rate)} must be a finite number.")
    dividend_yield = h.get("dividendYield")
    if not is_finite_number(dividend_yield):
        return _fatal("INVALID_SNAPSHOT", "dividendYield", f"dividendYield {_show(dividend_yield)} must be a finite number.")
    default_multiplier = h.get("defaultMultiplier")
    if not is_finite_number(default_multiplier) or default_multiplier <= 0:
        return _fatal(
            "INVALID_SNAPSHOT",
            "defaultMultiplier",
            f"defaultMultiplier {_show(default_multiplier)} must be a finite number > 0.",
        )
    # Without these two the UI cannot label the data honestly.
    synthetic = h.get("synthetic")
    if not isinstance(synthetic, bool):
        return _fatal("INVALID_SNAPSHOT", "synthetic", "synthetic must be true or false so the UI can label the data.")
    source = h.get("source")
    if not isinstance(source, str) or source.strip() == "":
        return _fatal("INVALID_SNAPSHOT", "source", "source must be a non-empty string so the UI can label the data.")
    rows = h.get("options")
    if not isinstance(rows, list):
        return _fatal("INVALID_SNAPSHOT", "options", "options must be an array.")

    assert isinstance(trading_date, str) and isinstance(snapshot_time, str)
    meta = SnapshotMeta(
        underlying=underlying,
        trading_date=trading_date,
        snapshot_time=snapshot_time,
        underlying_price=float(underlying_price),
        risk_free_rate=float(risk_free_rate),
        dividend_yield=float(dividend_yield),
        source=source,
        synthetic=synthetic,
    )

    issues: list[ValidationIssue] = []

    # ---- Futures (never fatal) ---------------------------------------------
    futures = _validate_futures(h, underlying, issues)

    # ---- Rows ----------------------------------------------------------------
    records: list[OptionRecord] = []
    seen: dict[tuple[str, str, float], int] = {}
    rejected_count = 0

    for index, row in enumerate(rows):
        row_errors: list[ValidationIssue] = []
        row_warnings: list[ValidationIssue] = []

        if not isinstance(row, dict):
            issues.append(_issue(index, "row", "Row is not an object.", "error"))
            rejected_count += 1
            continue

        expiration = row.get("expiration")
        if not is_valid_ymd(expiration):
            row_errors.append(
                _issue(index, "expiration", f"expiration {_show(expiration)} is not a valid YYYY-MM-DD date.", "error")
            )
        elif expiration < trading_date:
            row_errors.append(
                _issue(index, "expiration", f"expiration {expiration} is before tradingDate {trading_date}.", "error")
            )

        option_type = normalize_option_type(row.get("optionType"))
        if option_type is None:
            row_errors.append(
                _issue(index, "optionType", f"optionType {_show(row.get('optionType'))} is not call/put (or C/P).", "error")
            )

        strike = row.get("strike")
        if not is_finite_number(strike) or strike <= 0:
            row_errors.append(_issue(index, "strike", f"strike {_show(strike)} must be a finite number > 0.", "error"))

        oi = row.get("openInterest")
        if not is_finite_number(oi) or oi < 0:
            row_errors.append(_issue(index, "openInterest", f"openInterest {_show(oi)} must be a finite number >= 0.", "error"))
        elif not float(oi).is_integer():
            row_warnings.append(
                _issue(index, "openInterest", f"openInterest {oi} is not a whole number of contracts; kept as is.", "warning")
            )

        gamma = row.get("gamma")
        if not is_finite_number(gamma) or gamma < 0:
            row_errors.append(_issue(index, "gamma", f"gamma {_show(gamma)} must be a finite number >= 0.", "error"))

        multiplier = float(default_multiplier)
        if _is_present(row, "multiplier"):
            m = row["multiplier"]
            if not is_finite_number(m) or m <= 0:
                row_errors.append(_issue(index, "multiplier", f"multiplier {_show(m)} must be a finite number > 0.", "error"))
            else:
                multiplier = float(m)

        implied_volatility: float | None = None
        if _is_present(row, "impliedVolatility"):
            iv = row["impliedVolatility"]
            if is_finite_number(iv) and 0 < iv <= IV_MAX:
                implied_volatility = float(iv)
            else:
                row_warnings.append(
                    _issue(
                        index,
                        "impliedVolatility",
                        f"impliedVolatility {_show(iv)} is outside (0, {IV_MAX:g}]; value dropped.",
                        "warning",
                    )
                )

        if row_errors or option_type is None or not isinstance(expiration, str):
            issues.extend(row_errors)
            issues.extend(row_warnings)
            rejected_count += 1
            continue

        # Duplicate check only for rows that are otherwise valid, so a broken row
        # never "claims" a key and hides a later good one.
        key = (expiration, option_type, float(strike))
        first = seen.get(key)
        if first is not None:
            issues.append(
                _issue(
                    index,
                    "duplicate",
                    f"Duplicate of row {first} (same expiration, optionType, strike); first row kept.",
                    "error",
                )
            )
            issues.extend(row_warnings)
            rejected_count += 1
            continue
        seen[key] = index

        issues.extend(row_warnings)
        records.append(
            OptionRecord(
                underlying=underlying,
                snapshot_time=snapshot_time,
                expiration=expiration,
                option_type=option_type,
                strike=float(strike),
                open_interest=float(oi),
                gamma=float(gamma),
                multiplier=multiplier,
                underlying_price=float(underlying_price),
                source=source,
                implied_volatility=implied_volatility,
            )
        )

    if not records:
        return _fatal(
            "NO_VALID_RECORDS",
            "options",
            f"No valid option rows ({len(rows)} rows, {rejected_count} rejected).",
            issues,
        )

    return ValidatedSnapshot(
        meta=meta,
        futures=futures,
        records=records,
        issues=issues,
        accepted_count=len(records),
        rejected_count=rejected_count,
    )


def _validate_futures(h: dict[str, Any], underlying: Underlying, issues: list[ValidationIssue]) -> FuturesReference | None:
    """Returns a clean FuturesReference or None. Problems become warnings, never fatal."""

    def warn(field: str, message: str) -> None:
        issues.append(_issue(None, field, f"{message} Futures basis unavailable.", "warning"))

    if "futures" not in h:
        warn("futures", "futures field is missing.")
        return None
    f = h["futures"]
    if f is None:
        return None  # explicitly no futures observation: the basis step reports "missing"
    if not isinstance(f, dict):
        warn("futures", "futures is not an object.")
        return None

    expected = INSTRUMENT_MAP[underlying]
    if f.get("symbol") != expected:
        warn("futures.symbol", f"futures.symbol {_show(f.get('symbol'))} does not match {expected} for {underlying}.")
        return None
    contract = f.get("contract")
    if not isinstance(contract, str) or contract.strip() == "":
        warn("futures.contract", "futures.contract must be a non-empty string.")
        return None
    price = f.get("price")
    if not is_finite_number(price) or price <= 0:
        warn("futures.price", f"futures.price {_show(price)} must be a finite number > 0.")
        return None
    timestamp = f.get("timestamp")
    if not is_valid_iso_time(timestamp):
        warn("futures.timestamp", f"futures.timestamp {_show(timestamp)} is not an ISO 8601 time with an offset.")
        return None
    assert isinstance(timestamp, str)
    return FuturesReference(symbol=expected, contract=contract.strip(), price=float(price), timestamp=timestamp)
