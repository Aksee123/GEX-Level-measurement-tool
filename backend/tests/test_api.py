"""B3 API tests with a fake engine (B1/B2 are still stubs while this is written).

The fake returns the golden SPX_2026-12-02 result for every build, and records
what the API passed to it, so these tests check the HTTP layer only.
"""

from __future__ import annotations

import copy
import json
import os
import zlib
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from parity import FIXTURES_DIR, load_golden

from app.engine import Engine, get_engine
from app.main import create_app
from gex_engine.config import MethodologyConfig
from gex_engine.models import (
    Candle,
    CandleSeries,
    FuturesReference,
    PriceScaleKind,
    SnapshotMeta,
    SnapshotResultOk,
    ValidatedSnapshot,
    ValidationFailure,
)

FIXED_NOW = datetime(2026, 12, 3, 14, 30, 5, 123456, tzinfo=UTC)
FIXED_NOW_ISO = "2026-12-03T14:30:05.123Z"
VITE = "http://localhost:5173"

GOLDEN = load_golden("SPX_2026-12-02")


class FakeEngine(Engine):
    """Header-only validation, golden result for build, one-bar candles. Records every call."""

    def __init__(self, *, build_raises: Exception | None = None) -> None:
        self.cfgs: list[MethodologyConfig] = []
        self.computed_ats: list[str] = []
        self.candle_calls: list[dict[str, Any]] = []
        self.build_raises = build_raises

    def validate(self, raw: object) -> ValidatedSnapshot | ValidationFailure:
        if not isinstance(raw, dict) or raw.get("schemaVersion") != 1:
            return ValidationFailure(code="INVALID_SNAPSHOT", message="bad header (fake)", issues=[])
        if not raw.get("options"):
            return ValidationFailure(code="NO_VALID_RECORDS", message="no rows (fake)", issues=[])
        f = raw.get("futures")
        futures = (
            FuturesReference(symbol=f["symbol"], contract=f["contract"], price=f["price"], timestamp=f["timestamp"])
            if isinstance(f, dict)
            else None
        )
        meta = SnapshotMeta(
            underlying=raw["underlying"],
            trading_date=raw["tradingDate"],
            snapshot_time=raw["snapshotTime"],
            underlying_price=raw["underlyingPrice"],
            risk_free_rate=raw["riskFreeRate"],
            dividend_yield=raw["dividendYield"],
            source=raw["source"],
            synthetic=raw["synthetic"],
        )
        return ValidatedSnapshot(meta=meta, futures=futures, records=[], accepted_count=len(raw["options"]))

    def build(self, snapshot: ValidatedSnapshot, cfg: MethodologyConfig, computed_at: str) -> SnapshotResultOk:
        self.cfgs.append(cfg)
        self.computed_ats.append(computed_at)
        if self.build_raises is not None:
            raise self.build_raises
        body = copy.deepcopy(GOLDEN)
        body["metadata"]["computedAt"] = computed_at
        return SnapshotResultOk.model_validate(body)

    def candles(
        self,
        *,
        symbol: str,
        scale: PriceScaleKind,
        contract: str | None,
        trading_date: str,
        final_close: float,
        seed: int,
        sessions: int = 3,
    ) -> CandleSeries:
        self.candle_calls.append(
            {"symbol": symbol, "scale": scale, "contract": contract, "trading_date": trading_date,
             "final_close": final_close, "seed": seed, "sessions": sessions}
        )
        c = Candle(time=1, open=final_close, high=final_close, low=final_close, close=final_close)
        return CandleSeries(symbol=symbol, scale=scale, contract=contract, trading_date=trading_date, synthetic=True,
                            source="SYNTHETIC fake candles. Not market data.", candles=[c])


def _client(fixtures_dir: Path, engine: Engine) -> TestClient:
    app = create_app(fixtures_dir, clock=lambda: FIXED_NOW)
    app.dependency_overrides[get_engine] = lambda: engine
    return TestClient(app)


@pytest.fixture
def fake() -> FakeEngine:
    return FakeEngine()


@pytest.fixture
def client(fake: FakeEngine) -> TestClient:
    return _client(FIXTURES_DIR, fake)


# ---- small tmp fixture folders ---------------------------------------------


def header(underlying: str = "SPX", trading_date: str = "2026-12-02", **over: Any) -> dict[str, Any]:
    h: dict[str, Any] = {
        "schemaVersion": 1,
        "synthetic": True,
        "source": "SYNTHETIC api test snapshot. Not market data.",
        "underlying": underlying,
        "tradingDate": trading_date,
        "snapshotTime": f"{trading_date}T16:00:00-05:00",
        "underlyingPrice": 6000,
        "riskFreeRate": 0.04,
        "dividendYield": 0.013,
        "defaultMultiplier": 100,
        "futures": {"symbol": "ES", "contract": "ESZ6", "price": 6035, "timestamp": f"{trading_date}T16:00:00-05:00"},
        "options": [{"expiration": "2026-12-18", "optionType": "call", "strike": 6000, "openInterest": 1, "gamma": 0.001}],
    }
    h.update(over)
    return h


def make_dir(tmp_path: Path, files: dict[str, Any], index: list[dict[str, Any]] | None = None) -> Path:
    """files: name -> JSON value (or raw str written as is). Index defaults to one entry per file."""
    d = tmp_path / "fixtures"
    d.mkdir()
    for name, content in files.items():
        (d / name).write_text(content if isinstance(content, str) else json.dumps(content))
    if index is None:
        index = []
        for name in files:
            u, date = name.removesuffix(".json").split("_")
            index.append({"underlying": u, "tradingDate": date, "path": f"/fixtures/{name}", "synthetic": True})
    (d / "index.json").write_text(json.dumps(index))
    return d


# ---- health, methodology, index ---------------------------------------------


def test_health(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok", "version": "0.2.0", "data": "synthetic"}


def test_methodology_is_camel_case_default_config(client: TestClient) -> None:
    r = client.get("/api/methodology")
    assert r.status_code == 200
    body = r.json()
    assert body["ranking"]["topN"] == 10
    assert body["callWall"]["method"] == "call_gex"
    assert body["sign"] == {"call": 1, "put": -1, "label": body["sign"]["label"]}
    assert body["gammaFlip"]["stepPct"] == 0.0025
    assert body["futuresMapping"]["maxTimestampSkewMinutes"] == 30
    assert "top_n" not in json.dumps(body)


def test_snapshot_index_paths_and_order(client: TestClient) -> None:
    r = client.get("/api/snapshots")
    assert r.status_code == 200
    body = r.json()
    assert [(e["underlying"], e["tradingDate"]) for e in body] == [
        ("SPX", "2026-12-02"), ("SPX", "2026-12-01"), ("NDX", "2026-12-02"), ("NDX", "2026-12-01"),
    ]
    assert body[0]["path"] == "/api/snapshots/SPX/2026-12-02"
    assert body[3]["path"] == "/api/snapshots/NDX/2026-12-01"
    assert all(e["synthetic"] is True for e in body)
    assert body[0]["note"] == "normal day"


def test_snapshot_index_sorts_newest_first_and_skips_bad_entries(tmp_path: Path) -> None:
    h = header()
    d = make_dir(
        tmp_path,
        {"SPX_2026-12-01.json": h, "SPX_2026-12-02.json": h},
        index=[
            {"underlying": "SPX", "tradingDate": "2026-12-01", "path": "/fixtures/SPX_2026-12-01.json", "synthetic": True},
            {"underlying": "NDX", "tradingDate": "2026-11-30", "path": "/fixtures/NDX_2026-11-30.json", "synthetic": True},
            {"underlying": "SPX", "tradingDate": "2026-12-02", "path": "/fixtures/SPX_2026-12-02.json", "synthetic": True},
            {"underlying": "RUT", "tradingDate": "2026-12-02", "path": "/fixtures/RUT.json", "synthetic": True},
            {"underlying": "SPX", "tradingDate": "2026-12-03", "path": "/fixtures/no_suffix", "synthetic": True},
            "not an object",
        ],
    )
    body = _client(d, FakeEngine()).get("/api/snapshots").json()
    assert [(e["underlying"], e["tradingDate"]) for e in body] == [
        ("SPX", "2026-12-02"), ("SPX", "2026-12-01"), ("NDX", "2026-11-30"),
    ]
    assert "note" not in body[0]


def test_snapshot_index_corrupt_is_500(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {})
    (d / "index.json").write_text("{not json")
    r = _client(d, FakeEngine()).get("/api/snapshots")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "LOAD_FAILED"


# ---- snapshot result: ok and error table -------------------------------------


def test_snapshot_ok_uses_api_clock(client: TestClient, fake: FakeEngine) -> None:
    r = client.get("/api/snapshots/SPX/2026-12-02")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["metadata"]["computedAt"] == FIXED_NOW_ISO
    assert fake.computed_ats == [FIXED_NOW_ISO]
    assert body["instrument"] == "ES"


def _assert_error(r: Any, status: int, code: str, underlying: str, date: str) -> None:
    assert r.status_code == status, r.text
    body = r.json()
    assert body["status"] == "error"
    assert body["underlying"] == underlying
    assert body["tradingDate"] == date
    assert body["error"]["code"] == code
    assert body["error"]["message"]


def test_unsupported_symbol_is_422(client: TestClient) -> None:
    _assert_error(client.get("/api/snapshots/RUT/2026-12-02"), 422, "UNSUPPORTED_SYMBOL", "RUT", "2026-12-02")


def test_date_not_in_index_is_404(client: TestClient) -> None:
    _assert_error(client.get("/api/snapshots/SPX/2026-11-30"), 404, "NOT_FOUND", "SPX", "2026-11-30")


def test_indexed_but_missing_file_is_404(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": header()})
    (d / "SPX_2026-12-02.json").unlink()
    _assert_error(_client(d, FakeEngine()).get("/api/snapshots/SPX/2026-12-02"), 404, "NOT_FOUND", "SPX", "2026-12-02")


def test_index_path_cannot_escape_fixtures_dir(tmp_path: Path) -> None:
    (tmp_path / "outside.json").write_text(json.dumps(header()))
    d = make_dir(
        tmp_path,
        {},
        index=[{"underlying": "SPX", "tradingDate": "2026-12-02", "path": "/fixtures/../../outside.json", "synthetic": True}],
    )
    fake = FakeEngine()
    _assert_error(_client(d, fake).get("/api/snapshots/SPX/2026-12-02"), 404, "NOT_FOUND", "SPX", "2026-12-02")
    assert fake.cfgs == []


def test_bad_header_is_422_invalid_snapshot(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": header(schemaVersion=2)})
    r = _client(d, FakeEngine()).get("/api/snapshots/SPX/2026-12-02")
    _assert_error(r, 422, "INVALID_SNAPSHOT", "SPX", "2026-12-02")


def test_zero_valid_rows_is_422_no_valid_records(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": header(options=[])})
    r = _client(d, FakeEngine()).get("/api/snapshots/SPX/2026-12-02")
    _assert_error(r, 422, "NO_VALID_RECORDS", "SPX", "2026-12-02")


def test_corrupt_json_is_500_load_failed(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": '{"schemaVersion": 1, "options": ['})
    r = _client(d, FakeEngine()).get("/api/snapshots/SPX/2026-12-02")
    _assert_error(r, 500, "LOAD_FAILED", "SPX", "2026-12-02")


def test_unexpected_engine_exception_is_500_load_failed() -> None:
    fake = FakeEngine(build_raises=RuntimeError("boom"))
    r = _client(FIXTURES_DIR, fake).get("/api/snapshots/SPX/2026-12-02")
    _assert_error(r, 500, "LOAD_FAILED", "SPX", "2026-12-02")
    assert "boom" in r.json()["error"]["message"]


def test_file_request_mismatch_is_422(tmp_path: Path) -> None:
    # Index says SPX 2026-12-02, file holds SPX 2026-12-01.
    d = make_dir(
        tmp_path,
        {"SPX_2026-12-02.json": header(trading_date="2026-12-01")},
    )
    r = _client(d, FakeEngine()).get("/api/snapshots/SPX/2026-12-02")
    _assert_error(r, 422, "INVALID_SNAPSHOT", "SPX", "2026-12-02")
    assert "2026-12-01" in r.json()["error"]["message"]


# ---- query parameters ---------------------------------------------------------


def test_default_query_params_reach_engine(client: TestClient, fake: FakeEngine) -> None:
    client.get("/api/snapshots/SPX/2026-12-02")
    cfg = fake.cfgs[-1]
    assert cfg.call_wall.method == "call_gex"
    assert cfg.ranking.top_n == 10


def test_query_params_reach_engine(client: TestClient, fake: FakeEngine) -> None:
    r = client.get("/api/snapshots/SPX/2026-12-02", params={"callWallMethod": "call_oi", "topN": 5})
    assert r.status_code == 200
    cfg = fake.cfgs[-1]
    assert cfg.call_wall.method == "call_oi"
    assert cfg.call_wall.label == "Strike with the largest call open interest"
    assert cfg.ranking.top_n == 5
    assert cfg.ranking.label == "Top 5 strikes by absolute net GEX (all expirations)"


@pytest.mark.parametrize(
    "params",
    [{"topN": 0}, {"topN": 51}, {"topN": "ten"}, {"topN": 2.5}, {"callWallMethod": "put_gex"}, {"callWallMethod": ""}],
)
def test_bad_query_params_are_422(client: TestClient, fake: FakeEngine, params: dict[str, Any]) -> None:
    r = client.get("/api/snapshots/SPX/2026-12-02", params=params)
    assert r.status_code == 422
    assert "detail" in r.json()
    assert fake.cfgs == []


def test_top_n_bounds_are_inclusive(client: TestClient, fake: FakeEngine) -> None:
    assert client.get("/api/snapshots/SPX/2026-12-02", params={"topN": 1}).status_code == 200
    assert client.get("/api/snapshots/SPX/2026-12-02", params={"topN": 50}).status_code == 200
    assert [c.ranking.top_n for c in fake.cfgs] == [1, 50]


# ---- cache ------------------------------------------------------------------------


def test_cache_hit_then_miss_after_mtime_change(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": header()})
    fake = FakeEngine()
    c = _client(d, fake)
    url = "/api/snapshots/SPX/2026-12-02"

    first = c.get(url).json()
    second = c.get(url).json()
    assert len(fake.cfgs) == 1  # second call served from the cache
    assert first == second

    c.get(url, params={"topN": 5})
    assert len(fake.cfgs) == 2  # different key
    c.get(url, params={"topN": 10})
    assert len(fake.cfgs) == 2  # topN=10 is the default key

    f = d / "SPX_2026-12-02.json"
    st = f.stat()
    os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
    c.get(url)
    assert len(fake.cfgs) == 3  # file changed: rebuilt
    c.get(url)
    assert len(fake.cfgs) == 3


def test_errors_are_not_cached(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": header(schemaVersion=2)})
    c = _client(d, FakeEngine())
    url = "/api/snapshots/SPX/2026-12-02"
    assert c.get(url).status_code == 422
    f = d / "SPX_2026-12-02.json"
    f.write_text(json.dumps(header()))
    st = f.stat()
    os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
    assert c.get(url).status_code == 200


# ---- CORS -------------------------------------------------------------------------


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://127.0.0.1:5173"])
def test_cors_allows_vite_origins(client: TestClient, origin: str) -> None:
    r = client.get("/api/health", headers={"Origin": origin})
    assert r.headers.get("access-control-allow-origin") == origin


def test_cors_rejects_other_origins(client: TestClient) -> None:
    r = client.get("/api/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_cors_preflight(client: TestClient) -> None:
    r = client.options(
        "/api/snapshots",
        headers={"Origin": VITE, "Access-Control-Request-Method": "GET"},
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == VITE


# ---- candles ------------------------------------------------------------------------


def test_candles_futures_scale_default(client: TestClient, fake: FakeEngine) -> None:
    r = client.get("/api/candles/SPX/2026-12-02")
    assert r.status_code == 200
    body = r.json()
    assert body["symbol"] == "ES" and body["scale"] == "futures" and body["contract"] == "ESZ6"
    assert body["synthetic"] is True
    call = fake.candle_calls[-1]
    # Values from the fixture header: futures price 6035, contract ESZ6.
    assert call == {
        "symbol": "ES", "scale": "futures", "contract": "ESZ6", "trading_date": "2026-12-02",
        "final_close": 6035, "seed": zlib.crc32(b"SPX|2026-12-02|futures"), "sessions": 3,
    }


def test_candles_index_scale(client: TestClient, fake: FakeEngine) -> None:
    r = client.get("/api/candles/NDX/2026-12-02", params={"scale": "index"})
    assert r.status_code == 200
    body = r.json()
    assert body["symbol"] == "NDX" and body["scale"] == "index" and body["contract"] is None
    call = fake.candle_calls[-1]
    assert call["contract"] is None
    assert call["seed"] == zlib.crc32(b"NDX|2026-12-02|index")
    ndx = json.loads((FIXTURES_DIR / "NDX_2026-12-02.json").read_text())
    assert call["final_close"] == ndx["underlyingPrice"]


def test_candles_seed_is_stable_and_differs_by_scale(client: TestClient, fake: FakeEngine) -> None:
    client.get("/api/candles/SPX/2026-12-02")
    client.get("/api/candles/SPX/2026-12-02")
    client.get("/api/candles/SPX/2026-12-02", params={"scale": "index"})
    seeds = [c["seed"] for c in fake.candle_calls]
    assert seeds[0] == seeds[1]
    assert seeds[2] != seeds[0]


def test_candles_no_futures_is_404(client: TestClient) -> None:
    # NDX 2026-12-01 has futures: null (the "missing futures basis" case).
    r = client.get("/api/candles/NDX/2026-12-01")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NO_FUTURES"
    assert client.get("/api/candles/NDX/2026-12-01", params={"scale": "index"}).status_code == 200


@pytest.mark.parametrize("url", ["/api/candles/RUT/2026-12-02", "/api/candles/SPX/2026-11-30"])
def test_candles_unknown_is_404(client: TestClient, url: str) -> None:
    r = client.get(url)
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "NOT_FOUND", "message": r.json()["error"]["message"]}}


def test_candles_bad_scale_is_422(client: TestClient) -> None:
    assert client.get("/api/candles/SPX/2026-12-02", params={"scale": "weekly"}).status_code == 422


def test_candles_corrupt_file_is_500(tmp_path: Path) -> None:
    d = make_dir(tmp_path, {"SPX_2026-12-02.json": "[1, 2"})
    r = _client(d, FakeEngine()).get("/api/candles/SPX/2026-12-02")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "LOAD_FAILED"
