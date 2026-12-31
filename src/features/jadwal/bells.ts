// A bell pattern is stored as the clock times of every day. People think of it as a few numbers: when it starts, how
// long a period is, how many periods each day has, and the breaks. These go from the one to the other and back.
import { LIMITS } from './contract'
import type { BellEntry } from './rules'

export type Break = { after: number; minutes: number; label: string }
type Shape = { start: number; breaks: Break[] }
export type Plan = Shape & {
  minutes: number
  /** Periods per day, Senin first; 0 is off. */
  counts: number[]
  /** Days with a start or breaks of their own. */
  own: Record<number, Shape>
}
export const NEW_BELL: Plan = { start: 420, minutes: 40, counts: [8, 8, 8, 8, 5, 8, 0], breaks: [{ after: 4, minutes: 20, label: 'Istirahat' }], own: {} }

function entries({ start, breaks }: Shape, minutes: number, count: number): BellEntry[] {
  const list: BellEntry[] = []
  let time = start
  for (let n = 1; n <= count; n++) {
    list.push({ start: time, end: time += minutes, kind: 'lesson', label: '' })
    if (n < count) for (const pause of breaks) if (pause.after === n) list.push({ start: time, end: time += pause.minutes, kind: 'other', label: pause.label })
  }
  return list
}

export const daysOf = (plan: Plan): Record<number, BellEntry[]> =>
  Object.fromEntries(plan.counts.map((count, i) => [i + 1, entries(plan.own[i + 1] ?? plan, plan.minutes, count)]))

export function planOf(days: Record<number, BellEntry[]>): Plan {
  const shapes = [1, 2, 3, 4, 5, 6, 7].map(day => {
    const list = days[day] ?? [], breaks: Break[] = []
    let count = 0
    for (const { start, end, kind, label } of list) if (kind === 'lesson') count++; else breaks.push({ after: count, minutes: end - start, label })
    return { day, count, start: list[0]?.start ?? NEW_BELL.start, breaks, text: JSON.stringify(list) }
  })
  const first = Object.values(days).flat().find(({ kind }) => kind === 'lesson')
  const minutes = first ? first.end - first.start : NEW_BELL.minutes
  // The usual day is the one that explains the most days, and among equals the longest.
  const fits = (shape: Shape, day: typeof shapes[number]) => JSON.stringify(entries(shape, minutes, day.count)) === day.text
  const usual = [...shapes].filter(({ count }) => count).map(shape => ({ shape, days: shapes.filter(day => day.count && fits(shape, day)).length }))
    .sort((a, b) => b.days - a.days || b.shape.count - a.shape.count)[0]?.shape
  if (!usual) return { ...NEW_BELL, minutes, counts: Array<number>(7).fill(0) }
  const own = shapes.filter(day => day.count && !fits(usual, day)).map(({ day, start, breaks }) => [day, { start, breaks }])
  return { start: usual.start, breaks: usual.breaks, minutes, counts: shapes.map(({ count }) => count), own: Object.fromEntries(own) }
}

/** What the server would refuse in a plan, for the person who changed it. */
export function planProblem(plan: Plan): string | null {
  const days = Object.values(daysOf(plan))
  if (days.some(list => list.length > LIMITS.entries)) return `Paling banyak ${LIMITS.entries} jam dan istirahat dalam sehari.`
  if (days.some(list => (list.at(-1)?.end ?? 0) > 1440)) return 'Jam terakhir selesai lewat tengah malam.'
  return null
}

export const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}.${String(minutes % 60).padStart(2, '0')}`
/** "7", "07.00", "7:15", or "715" as minutes after midnight, or null. */
export function readClock(text: string): number | null {
  const [, h, m = '0'] = /^\s*(\d{1,2})(?:[.:]?(\d{2}))?\s*$/.exec(text) ?? []
  return h !== undefined && Number(h) < 24 && Number(m) < 60 ? Number(h) * 60 + Number(m) : null
}
