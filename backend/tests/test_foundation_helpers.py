"""Foundation helper tests. Expected values computed by hand (same references as the TS version)."""

import math
from datetime import UTC

import numpy as np
import pytest

from gex_engine.black_scholes import bs_gamma, bs_gamma_np, expiry_instant, norm_pdf, time_to_expiry_years
from gex_engine.config import DEFAULT_METHODOLOGY
from gex_engine.formula import apply_sign, gex_per_one_pct


def test_norm_pdf_at_zero():
    assert norm_pdf(0) == pytest.approx(0.3989422804, abs=1e-10)


def test_bs_gamma_reference():
    # S=K=100, T=1, sigma=0.2: d1 = 0.1, gamma = pdf(0.1) / 20 = 0.396952547 / 20
    assert bs_gamma(100, 100, 1, 0.2) == pytest.approx(0.0198476274, abs=1e-9)


def test_bs_gamma_dividend():
    # r=0.05, q=0.02: d1 = 0.25; gamma = e^-0.02 * pdf(0.25) / 20
    expected = math.exp(-0.02) * 0.3866681168 / 20
    assert bs_gamma(100, 100, 1, 0.2, 0.05, 0.02) == pytest.approx(expected, rel=1e-9)


def test_bs_gamma_bad_input():
    assert math.isnan(bs_gamma(100, 100, 0, 0.2))
    assert math.isnan(bs_gamma(100, 100, 1, 0))


def test_bs_gamma_np_matches_scalar():
    K = np.array([90.0, 100.0, 110.0])
    T = np.array([0.5, 1.0, 0.1])
    s = np.array([0.3, 0.2, 0.25])
    got = bs_gamma_np(105.0, K, T, s, 0.04, 0.01)
    for i in range(3):
        assert got[i] == pytest.approx(bs_gamma(105.0, K[i], T[i], s[i], 0.04, 0.01), rel=1e-12)


@pytest.mark.parametrize(
    "exp, iso",
    [
        ("2026-12-18", "2026-12-18T21:00:00+00:00"),  # EST
        ("2026-07-17", "2026-07-17T20:00:00+00:00"),  # EDT
        ("2026-03-06", "2026-03-06T21:00:00+00:00"),  # before DST start (Sun 8 Mar 2026)
        ("2026-03-09", "2026-03-09T20:00:00+00:00"),
        ("2026-10-30", "2026-10-30T20:00:00+00:00"),  # before DST end (Sun 1 Nov 2026)
        ("2026-11-02", "2026-11-02T21:00:00+00:00"),
    ],
)
def test_expiry_instant_dst(exp, iso):
    from datetime import datetime

    assert expiry_instant(exp).astimezone(UTC) == datetime.fromisoformat(iso)


def test_time_to_expiry():
    assert time_to_expiry_years("2026-12-17T16:00:00-05:00", "2026-12-18") == pytest.approx(1 / 365, abs=1e-12)
    assert time_to_expiry_years("2026-12-18T16:00:00-05:00", "2026-12-18") == 0
    assert math.isnan(time_to_expiry_years("not a date", "2026-12-18"))
    assert math.isnan(time_to_expiry_years("2026-12-18T16:00:00-05:00", "18/12/2026"))


def test_formula_hand_calc():
    # 0.001 * 1000 * 100 * 6000^2 * 0.01 = 3.6e7
    assert gex_per_one_pct(0.001, 1000, 100, 6000) == pytest.approx(36_000_000)
    assert gex_per_one_pct(0.001, 0, 100, 6000) == 0
    assert math.isnan(gex_per_one_pct(math.nan, 1, 100, 6000))


def test_apply_sign_default():
    assert apply_sign(5, "call", DEFAULT_METHODOLOGY.sign) == 5
    assert apply_sign(5, "put", DEFAULT_METHODOLOGY.sign) == -5
