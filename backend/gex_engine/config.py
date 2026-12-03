"""
Methodology configuration. SHARED CONTRACT (frozen, reviewer only).

Python mirror of the former src/config/methodology.ts. Every rule a client
might define differently lives here. These are PROTOTYPE DEFAULTS, not
client-approved specifications (see docs/open-questions.md).
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Literal

from .models import CallWallMethod


@dataclass(frozen=True)
class SignConvention:
    call: Literal[1, -1] = 1
    put: Literal[1, -1] = -1
    label: str = (
        "Illustrative convention: calls positive, puts negative. "
        "A modelling assumption, not observed dealer inventory."
    )


@dataclass(frozen=True)
class RankingConfig:
    method: Literal["abs_net_gex"] = "abs_net_gex"
    top_n: int = 10
    label: str = "Top 10 strikes by absolute net GEX (all expirations)"


@dataclass(frozen=True)
class CallWallConfig:
    method: CallWallMethod = "call_gex"
    label: str = "Strike with the largest call-side GEX"


CALL_WALL_LABELS: dict[str, str] = {
    "call_gex": "Strike with the largest call-side GEX",
    "call_oi": "Strike with the largest call open interest",
}


@dataclass(frozen=True)
class GammaFlipConfig:
    range_below_pct: float = 0.15
    range_above_pct: float = 0.15
    step_pct: float = 0.0025
    selection: Literal["nearest_to_spot"] = "nearest_to_spot"
    # BS gamma explodes near T = 0; options closer to expiry than this are excluded (1 hour).
    min_time_to_expiry_years: float = 1 / (365 * 24)


@dataclass(frozen=True)
class FuturesMappingConfig:
    method: Literal["additive_basis"] = "additive_basis"
    max_timestamp_skew_minutes: float = 30


@dataclass(frozen=True)
class MethodologyConfig:
    gex_formula: str = "GEX = gamma x open_interest x multiplier x S^2 x 0.01"
    gex_units: str = "USD per 1% move in the underlying"
    gamma_units: Literal["per_share_per_point"] = "per_share_per_point"
    sign: SignConvention = field(default_factory=SignConvention)
    ranking: RankingConfig = field(default_factory=RankingConfig)
    call_wall: CallWallConfig = field(default_factory=CallWallConfig)
    gamma_flip: GammaFlipConfig = field(default_factory=GammaFlipConfig)
    futures_mapping: FuturesMappingConfig = field(default_factory=FuturesMappingConfig)
    expiration_universe: Literal["all"] = "all"
    expiry_time_et: str = "16:00"
    eod_reference_label: str = "Previous regular-session close, 16:00 ET (assumed)"


DEFAULT_METHODOLOGY = MethodologyConfig()


def with_overrides(
    cfg: MethodologyConfig = DEFAULT_METHODOLOGY,
    *,
    call_wall_method: CallWallMethod | None = None,
    top_n: int | None = None,
) -> MethodologyConfig:
    """The overrides the API exposes as query parameters. Labels follow the values."""
    out = cfg
    if call_wall_method is not None:
        out = replace(out, call_wall=CallWallConfig(method=call_wall_method, label=CALL_WALL_LABELS[call_wall_method]))
    if top_n is not None:
        out = replace(
            out,
            ranking=replace(out.ranking, top_n=top_n, label=f"Top {top_n} strikes by absolute net GEX (all expirations)"),
        )
    return out


def methodology_as_dict(cfg: MethodologyConfig = DEFAULT_METHODOLOGY) -> dict:
    """camelCase dict for GET /api/methodology."""
    from dataclasses import asdict

    from pydantic.alias_generators import to_camel

    def camel(obj):
        if isinstance(obj, dict):
            return {to_camel(k): camel(v) for k, v in obj.items()}
        return obj

    return camel(asdict(cfg))
