// Marks of unavailable times (SPEC 6), as clock times. Pure; used by the grid.
import type { FullBell } from './contract'
import { DAYS, periodsOf } from './data'
import type { Mark } from './rules'

export type Free = Mark['mark'] | 'free'
type Span = { day: number; start: number; end: number }
const meets = (mark: Mark, span: Span) => mark.day === span.day && mark.start < span.end && span.start < mark.end

/** A period counts as marked when it overlaps a mark, even by a minute; "Tidak bisa" goes first. */
export function markAt(marks: Mark[], span: Span): Free {
  const found = marks.filter(mark => meets(mark, span))
  return found.some(({ mark }) => mark === 'no') ? 'no' : found.length ? 'avoid' : 'free'
}

/** The marks with this time set, and only this time: a longer mark around it keeps its other parts. */
export function setMark(marks: Mark[], span: Span, value: Free): Mark[] {
  const rest = marks.flatMap(mark => (meets(mark, span) ? [{ ...mark, end: span.start }, { ...mark, start: span.end }].filter(({ start, end }) => end > start) : [mark]))
  const all = value === 'free' ? rest : [...rest, { ...span, mark: value }]
  const joined: Mark[] = []
  for (const mark of all.sort((a, b) => a.day - b.day || a.start - b.start)) {
    const last = joined.at(-1)
    if (last && last.day === mark.day && last.mark === mark.mark && last.end >= mark.start) last.end = Math.max(last.end, mark.end); else joined.push({ day: mark.day, start: mark.start, end: mark.end, mark: mark.mark })
  }
  return joined
}

const NEXT: Record<Free, Free> = { free: 'avoid', avoid: 'no', no: 'free' }
/** A click on one time, or on the header of several: the next state when they are the same, else "Tidak bisa". */
export function cycle(marks: Mark[], spans: Span[], covered = spans): Mark[] {
  const states = new Set(covered.map(span => markAt(marks, span)))
  const value = states.size === 1 ? NEXT[[...states][0]!] : 'no'
  return spans.reduce((all, span) => setMark(all, span, value), marks)
}

/** Everything outside the periods of this pattern as "Tidak bisa". */
export const only = (bell: FullBell): Mark[] => DAYS.flatMap(day => {
  const periods = periodsOf(bell, day), start = periods[0]?.start ?? 1440, end = periods.at(-1)?.end ?? 1440
  return [{ day, start: 0, end: start }, { day, start: end, end: 1440 }].filter(span => span.end > span.start).map(span => ({ ...span, mark: 'no' as const }))
})
