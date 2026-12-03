// OWNER: S4 (UI). Level visibility is UI state, keyed by GexLevel.id.
// It never changes calculations.

export type Visibility = Readonly<Record<string, boolean>>;

/**
 * An id that has no saved value is visible (default true). Saved values are
 * kept across date and instrument changes, so the same id ("gamma_flip",
 * "call_wall", "top_gex:6000") keeps its state when it appears again.
 */
export function isVisible(visibility: Visibility, id: string): boolean {
  return visibility[id] !== false;
}

/** Flip exactly one id. Every other saved value is copied unchanged. */
export function toggleOne(visibility: Visibility, id: string): Visibility {
  return { ...visibility, [id]: !isVisible(visibility, id) };
}

/** Set the given ids (the levels currently shown) to one value. */
export function setMany(visibility: Visibility, ids: readonly string[], value: boolean): Visibility {
  const next: Record<string, boolean> = { ...visibility };
  for (const id of ids) next[id] = value;
  return next;
}
