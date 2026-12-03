// OWNER: S4 (UI)
import type { SnapshotResultOk } from "../../types";

export function collectWarnings(result: SnapshotResultOk): string[] {
  const out: string[] = [];
  const b = result.basis;
  if (b.status === "missing") {
    out.push(`Basis missing: levels are on the ${result.underlying} index scale, not ${result.instrument}.`);
  } else if (b.status === "stale") {
    out.push(
      `Basis stale: futures and index timestamps differ by ${b.timestampSkewMinutes ?? "?"} minutes. ${result.instrument} levels may be off.`,
    );
  }
  if (result.validation.rejected > 0) {
    out.push(`${result.validation.rejected} option rows rejected by validation (${result.validation.accepted} accepted).`);
  }
  if (result.gammaFlip.status === "none_in_range") out.push("No gamma flip found in the searched price range.");
  if (result.gammaFlip.status === "unavailable") {
    out.push(`Gamma flip unavailable: ${result.gammaFlip.reason ?? "no reason given"}.`);
  }
  // Engine warnings follow; exact repeats are dropped.
  return [...new Set([...out, ...b.warnings, ...result.metadata.warnings])];
}

export function WarningStrip({ result }: { result: SnapshotResultOk }) {
  const warnings = collectWarnings(result);
  const errors = result.validation.issues.filter((i) => i.severity === "error");
  if (warnings.length === 0) return null;
  return (
    <div className="warning-strip" role="status" data-testid="warnings">
      <ul>
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      {result.validation.issues.length > 0 ? (
        <details>
          <summary>
            Validation issues ({errors.length} rejected, {result.validation.issues.length - errors.length} warnings)
          </summary>
          <ul className="issues">
            {result.validation.issues.map((i, n) => (
              <li key={n}>
                <span className={i.severity === "error" ? "neg" : "muted"}>{i.severity}</span> row{" "}
                {i.index ?? "-"}, {i.field}: {i.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
