// Fractional positions for lists, cards, checklists, and checklist items (SPEC "Tasks"). Pure. A moved row gets a
// value between its new neighbours; when two neighbours get too close, the whole sibling group is renumbered in the
// same write.

/** Distance between neighbours after renumbering, and for a row added at an end. */
export const STEP = 1024
/** Below this gap, the siblings are renumbered. */
export const MIN_GAP = 1e-6

/** A value between `before` and `after` (null: no neighbour on that side). */
export function between(before: number | null, after: number | null): number {
  if (before === null && after === null) return STEP
  if (before === null) return (after as number) - STEP
  if (after === null) return before + STEP
  return (before + after) / 2
}

/** Whether a value between these two neighbours would be too close to one of them. */
export function tooClose(before: number | null, after: number | null): boolean {
  return before !== null && after !== null && after - before < MIN_GAP * 2
}

/** Evenly spaced positions for `count` rows, in order. */
export const spaced = (count: number): number[] => Array.from({ length: count }, (_, index) => (index + 1) * STEP)

/**
 * The position for a row inserted at `index` among `siblings` (their positions in order, the moving row left out).
 * `renumber` is set when the siblings must first get `spaced` positions; `position` is then computed on those.
 */
export function placeAt(siblings: number[], index: number): { position: number; renumber: boolean } {
  const at = Math.max(0, Math.min(index, siblings.length))
  const before = at > 0 ? siblings[at - 1]! : null
  const after = at < siblings.length ? siblings[at]! : null
  if (!tooClose(before, after)) return { position: between(before, after), renumber: false }
  const fresh = spaced(siblings.length)
  return { position: between(at > 0 ? fresh[at - 1]! : null, at < fresh.length ? fresh[at]! : null), renumber: true }
}
