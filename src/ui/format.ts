// OWNER: S4 (UI). Display formatting only. No calculations.

const GEX_UNITS: ReadonlyArray<{ size: number; suffix: string }> = [
  { size: 1e9, suffix: "B" },
  { size: 1e6, suffix: "M" },
  { size: 1e3, suffix: "K" },
];

function fixedFor(value: number): string {
  // Three significant digits: 1.23, 45.6, 456.
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

/** Magnitude only, e.g. "$1.23B", "$456M", "$12.3K", "$512". */
function formatMagnitude(abs: number): string {
  for (let i = 0; i < GEX_UNITS.length; i++) {
    const unit = GEX_UNITS[i]!;
    if (abs >= unit.size) {
      const text = fixedFor(abs / unit.size);
      // Rounding can produce "1000M": promote to the next larger unit.
      if (Number(text) >= 1000 && i > 0) {
        const bigger = GEX_UNITS[i - 1]!;
        return `$${fixedFor(abs / bigger.size)}${bigger.suffix}`;
      }
      return `$${text}${unit.suffix}`;
    }
  }
  // Below $1K: whole dollars, but round up into "$1.00K" when it would read "$1000".
  const whole = Math.round(abs);
  if (whole >= 1000) return "$1.00K";
  return `$${whole}`;
}

/**
 * GEX in dollars. Signed values always carry a "+" or "-" so the sign is
 * readable without color.
 */
export function formatGex(value: number, opts: { signed?: boolean } = {}): string {
  const signed = opts.signed ?? true;
  const magnitude = formatMagnitude(Math.abs(value));
  if (!signed) return magnitude;
  if (magnitude === "$0") return "$0";
  return value < 0 ? `-${magnitude}` : `+${magnitude}`;
}

const priceFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Price with 2 decimals and thousands separators, e.g. "6,018.25". */
export function formatPrice(value: number): string {
  return priceFormatter.format(value);
}

const countFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatCount(value: number): string {
  return countFormatter.format(value);
}

/** CSS class for a signed exposure. */
export function signClass(value: number): "pos" | "neg" | "zero" {
  if (value > 0) return "pos";
  if (value < 0) return "neg";
  return "zero";
}
