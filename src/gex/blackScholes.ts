/**
 * Shared Black-Scholes helpers (foundation, owned by the reviewer).
 * Used by the fixture generator (S1) and the gamma-flip reprice (S3).
 * Pure functions, no I/O.
 */

const MS_PER_YEAR = 365 * 24 * 60 * 60 * 1000;

/** Standard normal probability density. */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/**
 * Black-Scholes-Merton gamma, per share, per 1 point move in the underlying.
 * Same for calls and puts.
 *
 * @param S spot price
 * @param K strike
 * @param T time to expiry in years (must be > 0)
 * @param sigma annualized implied volatility, decimal (must be > 0)
 * @param r continuous risk-free rate, decimal
 * @param q continuous dividend yield, decimal
 * @returns gamma, or NaN when inputs are not usable
 */
export function bsGamma(S: number, K: number, T: number, sigma: number, r = 0, q = 0): number {
  if (!(S > 0) || !(K > 0) || !(T > 0) || !(sigma > 0)) return Number.NaN;
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  return (Math.exp(-q * T) * normPdf(d1)) / (S * sigma * sqrtT);
}

/** true when the given UTC instant is inside US daylight saving time. */
function isUsDst(year: number, month0: number, day: number): boolean {
  // DST: second Sunday of March to first Sunday of November.
  const nthSunday = (m0: number, n: number) => {
    const first = new Date(Date.UTC(year, m0, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const start = nthSunday(2, 2);
  const end = nthSunday(10, 1);
  if (month0 < 2 || month0 > 10) return false;
  if (month0 > 2 && month0 < 10) return true;
  if (month0 === 2) return day >= start;
  return day < end; // November
}

/**
 * Expiry instant for an expiration date at a given ET clock time.
 * @param expiration YYYY-MM-DD
 * @param timeET "HH:MM" in America/New_York
 */
export function expiryInstant(expiration: string, timeET = "16:00"): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiration);
  const t = /^(\d{2}):(\d{2})$/.exec(timeET);
  if (!m || !t) return new Date(Number.NaN);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const offsetHours = isUsDst(y, mo, d) ? 4 : 5; // ET = UTC - offset
  return new Date(Date.UTC(y, mo, d, Number(t[1]) + offsetHours, Number(t[2])));
}

/**
 * Year fraction (ACT/365) from a valuation time to an expiration date's expiry.
 * Returns a value <= 0 when already expired, NaN for bad input.
 */
export function timeToExpiryYears(valuationTimeISO: string, expiration: string, expiryTimeET = "16:00"): number {
  const v = Date.parse(valuationTimeISO);
  const e = expiryInstant(expiration, expiryTimeET).getTime();
  if (Number.isNaN(v) || Number.isNaN(e)) return Number.NaN;
  return (e - v) / MS_PER_YEAR;
}
