// OWNER: S1 (data). Minimal CSV adapter for vendor-style option rows.
import type { RawOptionRow } from "../../types";

type RowKey = keyof RawOptionRow;

/** Normalized header name (lower case, no spaces/underscores/dashes) to RawOptionRow key. */
const HEADER_ALIASES: Record<string, RowKey> = {
  expiration: "expiration",
  expiry: "expiration",
  optiontype: "optionType",
  type: "optionType",
  strike: "strike",
  openinterest: "openInterest",
  oi: "openInterest",
  gamma: "gamma",
  impliedvolatility: "impliedVolatility",
  iv: "impliedVolatility",
  multiplier: "multiplier",
};

const TEXT_FIELDS: ReadonlySet<RowKey> = new Set<RowKey>(["expiration", "optionType"]);
const REQUIRED_FIELDS: readonly RowKey[] = ["expiration", "optionType", "strike", "openInterest", "gamma"];

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function parseCell(key: RowKey, cell: string | undefined): unknown {
  if (cell === undefined) return null;
  const v = cell.trim();
  if (v === "") return null;
  if (TEXT_FIELDS.has(key)) return v;
  const n = Number(v);
  // Keep the raw text when it is not a number so validation can report it.
  return Number.isNaN(n) ? v : n;
}

/**
 * Parse a vendor-style CSV of option rows into RawOptionRow objects.
 * Expected header (case insensitive, any order):
 *   expiration,option_type,strike,open_interest,gamma,implied_volatility,multiplier
 * Values stay untrusted; validateSnapshot does the checking.
 *
 * Limitations (by design, no CSV library): a plain comma split. Quoted fields
 * containing commas are NOT supported. Unknown columns are ignored. Empty
 * cells and missing trailing cells become null. Numeric cells use Number();
 * non-numeric text is kept as the raw string so validation can report it.
 * A required column missing from the header gives null in every row.
 */
export function parseOptionsCsv(text: string): RawOptionRow[] {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  const headerLine = lines[0];
  if (headerLine === undefined) return [];

  const columns: (RowKey | null)[] = headerLine.split(",").map((h) => HEADER_ALIASES[normalizeHeader(h)] ?? null);

  return lines.slice(1).map((line) => {
    const cells = line.split(",");
    const row: Partial<Record<RowKey, unknown>> = {};
    for (const key of REQUIRED_FIELDS) row[key] = null;
    columns.forEach((key, i) => {
      // First column wins if a header appears twice.
      if (key !== null && (row[key] === undefined || row[key] === null)) row[key] = parseCell(key, cells[i]);
    });
    // Optional columns absent from the header stay absent from the row.
    return {
      expiration: row.expiration,
      optionType: row.optionType,
      strike: row.strike,
      openInterest: row.openInterest,
      gamma: row.gamma,
      ...("impliedVolatility" in row ? { impliedVolatility: row.impliedVolatility } : {}),
      ...("multiplier" in row ? { multiplier: row.multiplier } : {}),
    };
  });
}
