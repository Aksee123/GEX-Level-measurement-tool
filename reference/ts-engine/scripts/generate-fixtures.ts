// OWNER: S1 (data). `npm run fixtures`
//
// Writes SYNTHETIC snapshot files to public/fixtures plus index.json.
// Deterministic: the same seeds give byte-identical files. Not market data.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SnapshotFile, SnapshotIndexEntry } from "../src/types";
import {
  FIXTURE_SPECS,
  fixtureFileName,
  generateSnapshot,
  serializeSnapshot,
} from "../src/data/synthetic/generateSnapshot";
import { gexPerOnePct } from "../src/gex/formula";
import { validateSnapshot } from "../src/data/validation/validateSnapshot";

/**
 * Signed GEX (calls +, puts -) over the records that pass validateSnapshot, so the
 * printed number matches what the app computes (rejected and duplicate rows excluded).
 * Sanity print only.
 */
function signedGexValidated(file: SnapshotFile): { gex: number; rejected: number } {
  const outcome = validateSnapshot(file);
  if (!outcome.ok) return { gex: Number.NaN, rejected: file.options.length };
  let total = 0;
  for (const r of outcome.snapshot.records) {
    const g = gexPerOnePct(r.gamma, r.openInterest, r.multiplier, r.underlyingPrice);
    total += r.optionType === "call" ? g : -g;
  }
  return { gex: total, rejected: outcome.snapshot.rejectedCount };
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const outDir = join(root, "public", "fixtures");
  mkdirSync(outDir, { recursive: true });

  const index: SnapshotIndexEntry[] = [];
  for (const spec of FIXTURE_SPECS) {
    const { note, ...params } = spec;
    const file = generateSnapshot(params);
    const name = fixtureFileName(file);
    const text = serializeSnapshot(file);
    writeFileSync(join(outDir, name), text);
    index.push({
      underlying: file.underlying,
      tradingDate: file.tradingDate,
      path: `/fixtures/${name}`,
      synthetic: file.synthetic,
      note,
    });

    const expirations = new Set(file.options.map((r) => String(r.expiration))).size;
    const strikes = new Set(file.options.map((r) => String(r.strike))).size;
    const { gex, rejected } = signedGexValidated(file);
    console.log(
      [
        name.padEnd(20),
        `rows=${file.options.length}`,
        `expirations=${expirations}`,
        `strikes=${strikes}`,
        `rejected=${rejected}`,
        `netGEX@spot=${(gex / 1e9).toFixed(3)}bn USD/1% (validated rows)`,
        `futures=${file.futures ? `${file.futures.contract}@${file.futures.price} ${file.futures.timestamp}` : "null"}`,
        `size=${(text.length / 1024).toFixed(0)}KB`,
      ].join("  "),
    );
  }
  writeFileSync(join(outDir, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  console.log(`index.json: ${index.length} entries. All files are SYNTHETIC test data, not market data.`);
}

main();
