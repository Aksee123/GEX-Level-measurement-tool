"""B7 QA: the HTTP API with the REAL engine (matrix rows 1 to 5).

Expected values come from docs/API.md, the golden files (produced by the v1 TS
engine) and the fixture files themselves, never from the function under test.
"""

from __future__ import annotations

import json
import os
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from parity import FIXTURES_DIR, assert_close, load_fixture, load_golden

from app.main import create_app

NY = ZoneInfo("America/New_York")
SNAPSHOTS = ["SPX/2026-12-02", "SPX/2026-12-01", "NDX/2026-12-02", "NDX/2026-12-01"]


class TickingClock:
    """Each call is one second later, so a recomputed result has a new computedAt."""

    def __init__(self) -> None:
        self.now = datetime(2026, 12, 3, 12, 0, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        self.now += timedelta(seconds=1)
        return self.now


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


@pytest.fixture
def tmp_fixtures(tmp_path: Path) -> Path:
    for f in FIXTURES_DIR.glob("*.json"):
        shutil.copy(f, tmp_path / f.name)
    return tmp_path


def _without_computed_at(body: dict[str, Any]) -> dict[str, Any]:
    out = dict(body)
    out["metadata"] = {k: v for k, v in body["metadata"].items() if k != "computedAt"}
    return out


# ---- 1. every endpoint, status and error code ---------------------------------------------------

STATUS_CASES: list[tuple[str, int, str | None]] = [
    ("/api/health", 200, None),
    ("/api/methodology", 200, None),
    ("/api/snapshots", 200, None),
    ("/api/snapshots/SPX/2026-12-02", 200, None),
    ("/api/snapshots/SPX/2026-12-02?callWallMethod=call_oi&topN=5", 200, None),
    ("/api/snapshots/SPX/2026-12-02?topN=1", 200, None),
    ("/api/snapshots/SPX/2026-12-02?topN=50", 200, None),
    ("/api/snapshots/RUT/2026-12-02", 422, "UNSUPPORTED_SYMBOL"),
    ("/api/snapshots/spx/2026-12-02", 422, "UNSUPPORTED_SYMBOL"),  # symbols are case-sensitive
    ("/api/snapshots/SPX/1999-01-01", 404, "NOT_FOUND"),
    ("/api/snapshots/NDX/2026-12-03", 404, "NOT_FOUND"),
    ("/api/snapshots/SPX/index", 404, "NOT_FOUND"),  # index.json is never served as a snapshot
    ("/api/candles/SPX/2026-12-02", 200, None),
    ("/api/candles/SPX/2026-12-02?scale=index", 200, None),
    ("/api/candles/NDX/2026-12-01?scale=index", 200, None),
    ("/api/candles/NDX/2026-12-01?scale=futures", 404, "NO_FUTURES"),
    ("/api/candles/NDX/2026-12-01", 404, "NO_FUTURES"),  # futures is the default scale
    ("/api/candles/SPX/1999-01-01", 404, "NOT_FOUND"),
    ("/api/candles/RUT/2026-12-02", 404, "NOT_FOUND"),
    ("/api/candles/spx/2026-12-02", 404, "NOT_FOUND"),
]


@pytest.mark.parametrize(("url", "status", "code"), STATUS_CASES, ids=[c[0] for c in STATUS_CASES])
def test_qa_status_codes(client: TestClient, url: str, status: int, code: str | None) -> None:
    r = client.get(url)
    assert r.status_code == status
    body = r.json()
    if code is None:
        return
    if url.startswith("/api/snapshots/"):
        assert body["status"] == "error"
        assert body["error"]["code"] == code
    else:
        assert body == {"error": {"code": code, "message": body["error"]["message"]}}
        assert body["error"]["message"]


BAD_QUERIES = [
    "/api/snapshots/SPX/2026-12-02?topN=0",
    "/api/snapshots/SPX/2026-12-02?topN=51",
    "/api/snapshots/SPX/2026-12-02?topN=-1",
    "/api/snapshots/SPX/2026-12-02?topN=abc",
    "/api/snapshots/SPX/2026-12-02?topN=1.5",
    "/api/snapshots/SPX/2026-12-02?topN=",
    "/api/snapshots/SPX/2026-12-02?callWallMethod=bogus",
    "/api/snapshots/SPX/2026-12-02?callWallMethod=CALL_GEX",
    "/api/snapshots/SPX/2026-12-02?callWallMethod=",
    "/api/candles/SPX/2026-12-02?scale=bogus",
    "/api/candles/SPX/2026-12-02?scale=FUTURES",
    "/api/candles/SPX/2026-12-02?scale=",
]


@pytest.mark.parametrize("url", BAD_QUERIES)
def test_qa_bad_query_is_fastapi_422(client: TestClient, url: str) -> None:
    r = client.get(url)
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert isinstance(detail, list) and detail[0]["loc"][0] == "query"


def test_qa_methodology_matches_snapshot_metadata(client: TestClient) -> None:
    m = client.get("/api/methodology").json()
    assert m["ranking"]["topN"] == 10
    assert m["callWall"]["method"] == "call_gex"


def test_qa_index_lists_every_fixture_with_api_paths(client: TestClient) -> None:
    entries = client.get("/api/snapshots").json()
    assert [(e["underlying"], e["tradingDate"]) for e in entries] == [
        ("SPX", "2026-12-02"),
        ("SPX", "2026-12-01"),
        ("NDX", "2026-12-02"),
        ("NDX", "2026-12-01"),
    ]
    for e in entries:
        assert e["synthetic"] is True
        assert e["path"] == f"/api/snapshots/{e['underlying']}/{e['tradingDate']}"
        assert client.get(e["path"]).status_code == 200


@pytest.mark.parametrize("url", ["/api/snapshots/SPX/2026-12-02/", "/api/health/", "/api/snapshots/"])
def test_qa_trailing_slash_redirects_to_canonical(client: TestClient, url: str) -> None:
    r = client.get(url, follow_redirects=False)
    assert r.status_code == 307
    assert r.headers["location"].endswith(url.rstrip("/"))
    assert client.get(url).status_code == 200


def test_qa_very_long_date_is_404_not_500(client: TestClient) -> None:
    long_date = "2026-12-02" + "9" * 5000
    r = client.get(f"/api/snapshots/SPX/{long_date}")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"
    r = client.get(f"/api/candles/SPX/{long_date}")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.parametrize(
    "date_part",
    ["%2E%2E", "..%2Findex", "%2E%2E%2F%2E%2E%2Fpyproject", "..%5C..%5Cpyproject", "%2Fetc%2Fpasswd"],
)
@pytest.mark.parametrize("endpoint", ["snapshots", "candles"])
def test_qa_encoded_dot_dot_never_reads_outside(client: TestClient, endpoint: str, date_part: str) -> None:
    r = client.get(f"/api/{endpoint}/SPX/{date_part}")
    assert r.status_code == 404
    assert "tool.ruff" not in r.text and "root:" not in r.text


def test_qa_invalid_and_corrupt_files_on_real_engine(tmp_fixtures: Path) -> None:
    (tmp_fixtures / "SPX_2026-12-02.json").write_text("{not json", encoding="utf-8")
    raw = load_fixture("SPX_2026-12-01")
    raw["options"] = [dict(o, strike=-1) for o in raw["options"]]  # every row invalid
    (tmp_fixtures / "SPX_2026-12-01.json").write_text(json.dumps(raw), encoding="utf-8")
    hdr = load_fixture("NDX_2026-12-02")
    hdr["schemaVersion"] = 99
    (tmp_fixtures / "NDX_2026-12-02.json").write_text(json.dumps(hdr), encoding="utf-8")
    c = TestClient(create_app(tmp_fixtures))

    r = c.get("/api/snapshots/SPX/2026-12-02")
    assert (r.status_code, r.json()["error"]["code"]) == (500, "LOAD_FAILED")
    r = c.get("/api/snapshots/SPX/2026-12-01")
    assert (r.status_code, r.json()["error"]["code"]) == (422, "NO_VALID_RECORDS")
    r = c.get("/api/snapshots/NDX/2026-12-02")
    assert (r.status_code, r.json()["error"]["code"]) == (422, "INVALID_SNAPSHOT")
    # The untouched fixture still works from the same app.
    assert c.get("/api/snapshots/NDX/2026-12-01").status_code == 200


# ---- 2. parity of the served result with the golden files ---------------------------------------

PARITY = [
    ("/api/snapshots/SPX/2026-12-02", "SPX_2026-12-02", {"message"}),
    ("/api/snapshots/SPX/2026-12-01", "SPX_2026-12-01", {"message"}),
    ("/api/snapshots/NDX/2026-12-02", "NDX_2026-12-02", {"message"}),
    ("/api/snapshots/NDX/2026-12-01", "NDX_2026-12-01", {"message"}),
    (
        "/api/snapshots/SPX/2026-12-02?callWallMethod=call_oi&topN=5",
        "SPX_2026-12-02.call_oi_top5",
        {"message", "rankingMethod"},
    ),
]


@pytest.mark.parametrize(("url", "golden", "ignore"), PARITY, ids=[p[1] for p in PARITY])
def test_qa_served_result_matches_golden(client: TestClient, url: str, golden: str, ignore: set[str]) -> None:
    body = client.get(url).json()
    assert_close(_without_computed_at(body), _without_computed_at(load_golden(golden)), ignore=frozenset(ignore))


# ---- 3. cache ----------------------------------------------------------------------------------


def test_qa_cache_repeat_is_equal_and_fast_then_utime_recomputes(tmp_fixtures: Path) -> None:
    clock = TickingClock()
    api = create_app(tmp_fixtures, clock=clock)
    c = TestClient(api)
    url = "/api/snapshots/SPX/2026-12-02"

    t0 = time.perf_counter()
    first = c.get(url).json()
    cold = time.perf_counter() - t0
    t0 = time.perf_counter()
    second = c.get(url).json()
    warm = time.perf_counter() - t0

    assert second == first  # same computedAt too: served from the cache
    assert api.state.cache.hits == 1 and api.state.cache.misses == 1
    assert warm < cold

    path = tmp_fixtures / "SPX_2026-12-02.json"
    st = path.stat()
    os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000_000))
    third = c.get(url).json()
    assert api.state.cache.misses == 2
    assert third["metadata"]["computedAt"] != first["metadata"]["computedAt"]
    assert _without_computed_at(third) == _without_computed_at(first)


def test_qa_cache_keys_include_query(client: TestClient) -> None:
    a = client.get("/api/snapshots/SPX/2026-12-02").json()
    b = client.get("/api/snapshots/SPX/2026-12-02?topN=5").json()
    assert len([lv for lv in a["levels"] if lv["kind"] == "top_gex"]) == 10
    assert len([lv for lv in b["levels"] if lv["kind"] == "top_gex"]) == 5


# ---- 4. candles --------------------------------------------------------------------------------

CANDLE_CASES = [
    # url, symbol, scale, contract, reference close from the fixture file
    ("/api/candles/SPX/2026-12-02?scale=futures", "ES", "futures", "ESZ6", ("SPX_2026-12-02", "futures")),
    ("/api/candles/SPX/2026-12-01?scale=futures", "ES", "futures", "ESZ6", ("SPX_2026-12-01", "futures")),
    ("/api/candles/NDX/2026-12-02?scale=futures", "NQ", "futures", "NQZ6", ("NDX_2026-12-02", "futures")),
    ("/api/candles/NDX/2026-12-01?scale=index", "NDX", "index", None, ("NDX_2026-12-01", "index")),
    ("/api/candles/SPX/2026-12-02?scale=index", "SPX", "index", None, ("SPX_2026-12-02", "index")),
]


@pytest.mark.parametrize(("url", "symbol", "scale", "contract", "ref"), CANDLE_CASES, ids=[c[0] for c in CANDLE_CASES])
def test_qa_candles(
    client: TestClient, url: str, symbol: str, scale: str, contract: str | None, ref: tuple[str, str]
) -> None:
    body = client.get(url).json()
    assert body["symbol"] == symbol and body["scale"] == scale and body["contract"] == contract
    assert body["synthetic"] is True and "not market data" in body["source"].lower()
    bars = body["candles"]
    assert len(bars) == 3 * 78 == 234
    times = [b["time"] for b in bars]
    assert times == sorted(times) and len(set(times)) == len(times)
    days: set[str] = set()
    for b in bars:
        local = datetime.fromtimestamp(b["time"], tz=NY)
        minutes = local.hour * 60 + local.minute
        assert 9 * 60 + 30 <= minutes <= 15 * 60 + 55  # bar open times; the last bar closes at 16:00
        assert b["low"] <= min(b["open"], b["close"]) <= max(b["open"], b["close"]) <= b["high"]
        days.add(local.date().isoformat())
    assert len(days) == 3 and max(days) == body["tradingDate"]
    fixture = load_fixture(ref[0])
    expected_close = fixture["futures"]["price"] if ref[1] == "futures" else fixture["underlyingPrice"]
    assert bars[-1]["close"] == expected_close
    assert client.get(url).json() == body  # deterministic


def test_qa_candles_differ_by_date(client: TestClient) -> None:
    a = client.get("/api/candles/SPX/2026-12-02").json()["candles"]
    b = client.get("/api/candles/SPX/2026-12-01").json()["candles"]
    assert [x["time"] for x in a] != [x["time"] for x in b]
    assert [x["close"] for x in a[:-1]] != [x["close"] for x in b[:-1]]


# ---- 5. concurrency ----------------------------------------------------------------------------


def test_qa_twenty_parallel_requests_identical(tmp_fixtures: Path) -> None:
    c = TestClient(create_app(tmp_fixtures, clock=TickingClock()))
    url = "/api/snapshots/SPX/2026-12-02"
    with ThreadPoolExecutor(max_workers=20) as pool:
        responses = list(pool.map(lambda _: c.get(url), range(20)))
    assert [r.status_code for r in responses] == [200] * 20
    bodies = [_without_computed_at(r.json()) for r in responses]
    assert all(b == bodies[0] for b in bodies)
    assert bodies[0]["status"] == "ok"
