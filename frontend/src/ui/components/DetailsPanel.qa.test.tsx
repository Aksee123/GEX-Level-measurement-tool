// @vitest-environment jsdom
// B7 QA: the Basis row of the details panel (bug QA-2: "10.00  ESZ6" had two spaces).
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SnapshotResultOk } from "../../types";
import { toyResult } from "../chart/chartTestData";
import { DetailsPanel } from "./DetailsPanel";

afterEach(cleanup);

function basisRow(result: SnapshotResultOk): string {
  render(<DetailsPanel result={result} focus={{ kind: "level", id: "top_gex:106" }} pinned={false} />);
  const dt = screen.getByText("Basis");
  return dt.parentElement?.querySelector("dd")?.textContent ?? "";
}

describe("DetailsPanel basis text", () => {
  it("ok basis: value and contract separated by one space", () => {
    expect(basisRow(toyResult(10))).toBe("10.00 ESZ6");
  });

  it("stale basis: value, (stale), contract", () => {
    const r = toyResult(10);
    expect(basisRow({ ...r, basis: { ...r.basis, status: "stale" } })).toBe("10.00 (stale) ESZ6");
  });

  it("ok basis without a contract: value only, no trailing space", () => {
    const r = toyResult(10);
    expect(basisRow({ ...r, basis: { ...r.basis, futuresContract: null } })).toBe("10.00");
  });

  it("missing basis", () => {
    expect(basisRow(toyResult(null))).toBe("missing (no ES observation)");
  });
});
