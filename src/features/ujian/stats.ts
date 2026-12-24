// Which try counts, who is ahead, and an exam's figures (SPEC 11). Pure: the server ranks with it, the page adds up.

type Scored = { id: number; participant: number | null; score: number | null; seconds: number }

/** Above 0 when `a` is the better one: score, then the shorter time. Of tries that all wait for a teacher, the last. */
const compare = (a: Scored, b: Scored) => a.score === null && b.score === null ? a.id - b.id : (a.score ?? -1) - (b.score ?? -1) || b.seconds - a.seconds
/** Each participant's best try, with how many they made. Without an account every attempt is somebody. */
export function bestOf<T extends Scored>(rows: readonly T[]): (T & { tries: number })[] {
  const best = new Map<string, T & { tries: number }>()
  for (const row of rows) {
    const key = row.participant === null ? `a${row.id}` : `p${row.participant}`, old = best.get(key), tries = (old?.tries ?? 0) + 1
    best.set(key, old && compare(old, row) >= 0 ? { ...old, tries } : { ...row, tries })
  }
  return [...best.values()]
}
/** Those with a score, best first; the same score in the same time shares a place. */
export function ranked<T extends Scored>(rows: readonly T[]): (T & { place: number })[] {
  const out: (T & { place: number })[] = []
  rows.filter(row => row.score !== null).sort((a, b) => compare(b, a) || a.id - b.id).forEach((row, i) => {
    const before = out[i - 1]
    out.push({ ...row, place: before && compare(before, row) === 0 ? before.place : i + 1 })
  })
  return out
}
export type Figures = { count: number; average: number; highest: number; lowest: number; spread: number; passed: number | null }
/** `spread` is the standard deviation, `passed` the share from 0 to 1. Null when nobody has a score yet. */
export function figures(scores: readonly number[], pass: number | null): Figures | null {
  const count = scores.length
  if (!count) return null
  const average = scores.reduce((sum, score) => sum + score, 0) / count
  return {
    count, average, highest: Math.max(...scores), lowest: Math.min(...scores), spread: Math.sqrt(scores.reduce((sum, score) => sum + (score - average) ** 2, 0) / count),
    passed: pass === null ? null : scores.filter(score => score >= pass).length / count,
  }
}
