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

/** Signed GEX at spot (calls +, puts -), summed over the rows that look valid. Sanity print only. */
function signedGexAtSpot(file: SnapshotFile): number {
  let total = 0;
  for (const r of file.options) {
    const { gamma, openInterest, strike, optionType } = r;
    if (typeof gamma !== "number" || typeof openInterest !== "number" || openInterest < 0) continue;
    if (typeof strike !== "number" || strike <= 0) continue;
    if (optionType !== "call" && optionType !== "put") continue;
    const g = gexPerOnePct(gamma, openInterest, file.defaultMultiplier, file.underlyingPrice);
    total += optionType === "call" ? g : -g;
  }
  return total;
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
    const gex = signedGexAtSpot(file);
    console.log(
      [
        name.padEnd(20),
        `rows=${file.options.length}`,
        `expirations=${expirations}`,
        `strikes=${strikes}`,
        `netGEX@spot=${(gex / 1e9).toFixed(3)}bn USD/1%`,
        `futures=${file.futures ? `${file.futures.contract}@${file.futures.price} ${file.futures.timestamp}` : "null"}`,
        `size=${(text.length / 1024).toFixed(0)}KB`,
      ].join("  "),
    );
  }
  writeFileSync(join(outDir, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  console.log(`index.json: ${index.length} entries. All files are SYNTHETIC test data, not market data.`);
}

main();
