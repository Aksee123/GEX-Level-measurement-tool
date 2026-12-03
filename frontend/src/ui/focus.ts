// OWNER: S4 (UI). What the details panel describes.
export type Focus = { kind: "level"; id: string } | { kind: "strike"; strike: number } | null;

export function sameFocus(a: Focus, b: Focus): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "level" && b.kind === "level") return a.id === b.id;
  if (a.kind === "strike" && b.kind === "strike") return a.strike === b.strike;
  return false;
}
