"""
SHARED CONTRACT (frozen, reviewer only).

Python mirror of frontend/src/types.ts. The API returns these models serialized
with camelCase aliases, so the JSON is identical in shape to what the React UI
already consumes. Do not edit in a session branch: request changes in the PR.

Internal engine inputs (OptionRecord, ValidatedSnapshot) are plain frozen
dataclasses for speed. Everything the API returns is a pydantic model.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Underlying = Literal["SPX", "NDX"]
FuturesSymbol = Literal["ES", "NQ"]
OptionType = Literal["call", "put"]
LevelKind = Literal["top_gex", "gamma_flip", "call_wall"]
CallWallMethod = Literal["call_gex", "call_oi"]
SnapshotErrorCode = Literal[
    "NOT_FOUND", "LOAD_FAILED", "INVALID_SNAPSHOT", "NO_VALID_RECORDS", "UNSUPPORTED_SYMBOL"
]
PriceScaleKind = Literal["futures", "index"]

INSTRUMENT_MAP: dict[str, FuturesSymbol] = {"SPX": "ES", "NDX": "NQ"}
SUPPORTED_UNDERLYINGS: tuple[str, ...] = ("SPX", "NDX")


def _omit_none(value: object) -> bool:
    return value is None


class ApiModel(BaseModel):
    """camelCase JSON, snake_case Python. Optional fields marked with OMIT are left out when None."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=False)


def OMIT(default=None):  # noqa: N802  (reads like a marker)
    """Field that is omitted from JSON when None (TS optional property `x?:`)."""
    return Field(default=default, exclude_if=_omit_none)


# ---------------------------------------------------------------------------
# Engine inputs (internal, not serialized)
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class FuturesReference:
    symbol: FuturesSymbol
    contract: str
    price: float
    timestamp: str  # ISO 8601 with offset


@dataclass(frozen=True, slots=True)
class OptionRecord:
    underlying: Underlying
    snapshot_time: str
    expiration: str  # YYYY-MM-DD
    option_type: OptionType
    strike: float
    open_interest: float
    gamma: float  # per share, per 1 index point
    multiplier: float
    underlying_price: float
    source: str
    implied_volatility: float | None = None


@dataclass(frozen=True, slots=True)
class SnapshotMeta:
    underlying: Underlying
    trading_date: str
    snapshot_time: str
    underlying_price: float
    risk_free_rate: float
    dividend_yield: float
    source: str
    synthetic: bool


class ValidationIssue(ApiModel):
    index: int | None
    field: str
    message: str
    severity: Literal["error", "warning"]


@dataclass(slots=True)
class ValidatedSnapshot:
    meta: SnapshotMeta
    futures: FuturesReference | None
    records: list[OptionRecord]
    issues: list[ValidationIssue] = field(default_factory=list)
    accepted_count: int = 0
    rejected_count: int = 0


@dataclass(frozen=True, slots=True)
class ValidationFailure:
    code: Literal["INVALID_SNAPSHOT", "NO_VALID_RECORDS", "UNSUPPORTED_SYMBOL"]
    message: str
    issues: list[ValidationIssue]


# ---------------------------------------------------------------------------
# Engine outputs (serialized)
# ---------------------------------------------------------------------------


class StrikeExposure(ApiModel):
    """call_gex and put_gex are UNSIGNED magnitudes. net_gex applies the sign convention."""

    strike: float
    call_gex: float
    put_gex: float
    net_gex: float
    total_absolute_gex: float
    call_open_interest: float
    put_open_interest: float


class ExpirationExposure(ApiModel):
    expiration: str
    call_gex: float
    put_gex: float
    net_gex: float


class RankedLevel(ApiModel):
    strike: float
    net_gex: float
    rank: int


class CallWallResult(ApiModel):
    strike: float
    value: float
    method: CallWallMethod


class GammaProfilePoint(ApiModel):
    price: float
    net_gex: float


class GridSpec(ApiModel):
    min: float
    max: float
    step: float


class GammaFlipResult(ApiModel):
    status: Literal["found", "none_in_range", "unavailable"]
    crossings: list[float]
    selected: float | None
    selection_rule: str
    method: Literal["bs_reprice_grid"] = "bs_reprice_grid"
    grid: GridSpec
    profile: list[GammaProfilePoint]
    excluded_records: int
    reason: str | None = OMIT()


class BasisResult(ApiModel):
    status: Literal["ok", "missing", "stale"]
    basis: float | None
    futures_contract: str | None
    futures_price: float | None
    futures_timestamp: str | None
    index_timestamp: str
    timestamp_skew_minutes: float | None
    warnings: list[str]


class GexLevel(ApiModel):
    id: str
    kind: LevelKind
    label: str
    source_underlying: Underlying
    mapped_instrument: FuturesSymbol
    source_price: float
    mapped_price: float | None
    exposure: float | None
    rank: int | None = OMIT()


class CalculationMetadata(ApiModel):
    trading_date: str
    snapshot_time: str
    data_source: str
    synthetic: bool
    gex_convention: str
    gex_units: str
    call_wall_method: str
    ranking_method: str
    gamma_flip_method: str
    expiration_universe: str
    futures_contract: str | None = OMIT()
    futures_basis: float | None = OMIT()
    mapping_timestamp: str | None = OMIT()
    computed_at: str
    warnings: list[str]


class ValidationSummary(ApiModel):
    accepted: int
    rejected: int
    issues: list[ValidationIssue]


class SnapshotResultOk(ApiModel):
    status: Literal["ok"] = "ok"
    underlying: Underlying
    instrument: FuturesSymbol
    underlying_price: float
    metadata: CalculationMetadata
    validation: ValidationSummary
    ladder: list[StrikeExposure]
    by_expiration: list[ExpirationExposure]
    levels: list[GexLevel]
    top_levels: list[RankedLevel]
    gamma_flip: GammaFlipResult
    call_wall: CallWallResult | None
    basis: BasisResult


class SnapshotError(ApiModel):
    code: SnapshotErrorCode
    message: str


class SnapshotResultError(ApiModel):
    status: Literal["error"] = "error"
    underlying: str
    trading_date: str
    error: SnapshotError


class SnapshotIndexEntry(ApiModel):
    underlying: Underlying
    trading_date: str
    path: str  # API path, e.g. "/api/snapshots/SPX/2026-12-02"
    synthetic: bool
    note: str | None = OMIT()


# ---------------------------------------------------------------------------
# Market data for the price chart (new in v2)
# ---------------------------------------------------------------------------


class Candle(ApiModel):
    time: int  # UTC seconds (lightweight-charts UTCTimestamp)
    open: float
    high: float
    low: float
    close: float


class CandleSeries(ApiModel):
    symbol: str  # "ES", "NQ", "SPX" or "NDX"
    scale: PriceScaleKind
    contract: str | None  # e.g. "ESZ6"; None for the index scale
    trading_date: str
    interval: Literal["5m"] = "5m"
    synthetic: bool
    source: str
    candles: list[Candle]
