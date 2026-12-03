"""OWNER: B3. Thin wrapper around gex_engine, provided as a FastAPI dependency.

Tests swap it with `app.dependency_overrides[get_engine] = lambda: FakeEngine()`.
"""

from __future__ import annotations

from gex_engine.candles import generate_candles
from gex_engine.config import MethodologyConfig
from gex_engine.models import CandleSeries, PriceScaleKind, SnapshotResultOk, ValidatedSnapshot, ValidationFailure
from gex_engine.pipeline import build_snapshot_result
from gex_engine.validation import validate_snapshot


class Engine:
    def validate(self, raw: object) -> ValidatedSnapshot | ValidationFailure:
        return validate_snapshot(raw)

    def build(self, snapshot: ValidatedSnapshot, cfg: MethodologyConfig, computed_at: str) -> SnapshotResultOk:
        return build_snapshot_result(snapshot, cfg, computed_at=computed_at)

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
        return generate_candles(
            symbol=symbol,
            scale=scale,
            contract=contract,
            trading_date=trading_date,
            final_close=final_close,
            seed=seed,
            sessions=sessions,
        )


_ENGINE = Engine()


def get_engine() -> Engine:
    return _ENGINE
