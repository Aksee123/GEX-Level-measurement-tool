"""One real-engine test per engine-backed endpoint. Skipped while B1/B2 stubs raise NotImplementedError.

The reviewer runs these after merging B1 and B2.
"""

from __future__ import annotations

import zlib

import pytest
from fastapi.testclient import TestClient
from parity import load_fixture, load_golden

from app.main import create_app
from gex_engine.candles import generate_candles
from gex_engine.config import DEFAULT_METHODOLOGY
from gex_engine.models import ValidatedSnapshot
from gex_engine.pipeline import build_snapshot_result
from gex_engine.validation import validate_snapshot


def _require_snapshot_engine() -> ValidatedSnapshot:
    try:
        snap = validate_snapshot(load_fixture("SPX_2026-12-02"))
        assert isinstance(snap, ValidatedSnapshot)
        build_snapshot_result(snap, DEFAULT_METHODOLOGY, computed_at="2026-12-03T00:00:00.000Z")
    except NotImplementedError:
        pytest.skip("waiting for B1/B2")
    return snap


def _require_candles_engine() -> None:
    try:
        generate_candles(symbol="ES", scale="futures", contract="ESZ6", trading_date="2026-12-02",
                         final_close=6035.0, seed=1, sessions=3)
    except NotImplementedError:
        pytest.skip("waiting for B2")


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


@pytest.mark.parametrize(
    ("url", "golden", "ignore"),
    [
        ("/api/snapshots/SPX/2026-12-02", "SPX_2026-12-02", {"message", "computedAt"}),
        ("/api/snapshots/SPX/2026-12-01", "SPX_2026-12-01", {"message", "computedAt"}),
        ("/api/snapshots/NDX/2026-12-01", "NDX_2026-12-01", {"message", "computedAt"}),
        (
            "/api/snapshots/SPX/2026-12-02?callWallMethod=call_oi&topN=5",
            "SPX_2026-12-02.call_oi_top5",
            {"message", "computedAt", "rankingMethod"},
        ),
    ],
)
def test_real_snapshot_matches_golden(client: TestClient, url: str, golden: str, ignore: set[str]) -> None:
    from parity import assert_close

    _require_snapshot_engine()
    r = client.get(url)
    assert r.status_code == 200, r.text
    assert_close(r.json(), load_golden(golden), ignore=frozenset(ignore))
    assert r.json()["metadata"]["computedAt"].endswith("Z")


def test_real_candles_close_at_reference(client: TestClient) -> None:
    _require_snapshot_engine()
    _require_candles_engine()
    fixture = load_fixture("SPX_2026-12-02")

    fut = client.get("/api/candles/SPX/2026-12-02")
    assert fut.status_code == 200, fut.text
    body = fut.json()
    assert body["symbol"] == "ES" and body["synthetic"] is True
    assert body["candles"][-1]["close"] == pytest.approx(fixture["futures"]["price"])
    assert client.get("/api/candles/SPX/2026-12-02").json() == body  # deterministic

    idx = client.get("/api/candles/SPX/2026-12-02?scale=index").json()
    assert idx["symbol"] == "SPX" and idx["contract"] is None
    assert idx["candles"][-1]["close"] == pytest.approx(fixture["underlyingPrice"])

    # Same seed rule the API uses, called on the engine directly.
    direct = generate_candles(symbol="ES", scale="futures", contract="ESZ6", trading_date="2026-12-02",
                              final_close=fixture["futures"]["price"], seed=zlib.crc32(b"SPX|2026-12-02|futures"))
    assert direct.model_dump(by_alias=True, mode="json") == body
