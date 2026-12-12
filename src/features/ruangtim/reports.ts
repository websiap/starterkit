// Laporan Kinerja's rules (SPEC "Laporan Kinerja"): the status of a card for a person in a period, the counts, the
// score and rating (our own formula), the advice sentence, the blockers, and the chart. Pure: the server feeds it rows
// (report-data.ts), the tests check it, and the browser may reuse it.
import { addDays, dayStart, weekday } from './app/format'
import type { ListType } from './contract-tasks'

const DAY = 86_400_000

/** A period of whole days in the company's time zone: `[start, end)`, judged at `cutoff` (its end, or now). */
export type Period = { from: string; to: string; start: number; end: number; cutoff: number }

/** The period from day `from` to day `to` (both included, `YYYY-MM-DD`). */
export function periodOf(from: string, to: string, timeZone: string, now = Date.now()): Period {
  const start = dayStart(from, timeZone)
  const end = dayStart(addDays(to, 1), timeZone)
  return { from, to, start, end, cutoff: Math.max(start, Math.min(end, now)) }
}

/** What the report needs of a card. `firstMoveAt`: its first move out of the list it was created in. */
export type ReportCard = {
  id: number
  name: string
  roomId: number
  roomName: string
  listName: string
  completeType: ListType
  completeSetAt: number | null
  dueAt: number | null
  createdAt: number
  firstMoveAt: number | null
}

/** Selesai, Terlambat, Sesuai jadwal (open, due later), Tanpa tenggat (open, no due date), Batal. */
export type CardStatus = 'done' | 'late' | 'doing' | 'todo' | 'blocked'

/** The card's status in the period, or null when it does not count (made after the cut-off, finished before the start). */
export function statusOf(card: ReportCard, period: Period): CardStatus | null {
  if (card.createdAt >= period.cutoff) return null
  if (card.completeType === 'blocked') return 'blocked'
  const finishedAt = card.completeType === 'done' ? card.completeSetAt : null
  if (finishedAt !== null && finishedAt < period.cutoff) return finishedAt >= period.start ? 'done' : null
  if (card.dueAt === null) return 'todo'
  return card.dueAt < period.cutoff ? 'late' : 'doing'
}

/** When the card was finished, if before the cut-off. */
const finishedBy = (card: ReportCard, period: Period) =>
  card.completeType === 'done' && card.completeSetAt !== null && card.completeSetAt < period.cutoff ? card.completeSetAt : null

export type Counts = {
  done: number
  late: number
  doing: number
  todo: number
  blocked: number
  /** Selesai after its due date (shown, not scored). */
  doneLate: number
  /** Terlambat by more than 3 days at the cut-off. */
  lateLong: number
  /** S + T + D + B (Batal not included). */
  total: number
}

export type Rated = { status: CardStatus; card: ReportCard }

/** Each counted card with its status, in the order given. */
export function rate(cards: readonly ReportCard[], period: Period): Rated[] {
  const rated: Rated[] = []
  for (const card of cards) {
    const status = statusOf(card, period)
    if (status) rated.push({ status, card })
  }
  return rated
}

export function countsOf(rated: readonly Rated[], period: Period): Counts {
  const counts: Counts = { done: 0, late: 0, doing: 0, todo: 0, blocked: 0, doneLate: 0, lateLong: 0, total: 0 }
  for (const { status, card } of rated) {
    counts[status]++
    if (status === 'done' && card.dueAt !== null && card.completeSetAt! > card.dueAt) counts.doneLate++
    if (status === 'late' && period.cutoff - card.dueAt! > 3 * DAY) counts.lateLong++
  }
  counts.total = counts.done + counts.late + counts.doing + counts.todo
  return counts
}

/** `(3S + D − 2T) / max(1, N)`: from −2 (everything late) to 3 (everything finished). */
export const scoreOf = (counts: Counts) => (3 * counts.done + counts.doing - 2 * counts.late) / Math.max(1, counts.total)

export type Rating = 'good' | 'fair' | 'poor' | 'none'
export const RATING_LABELS: Record<Rating, string> = { good: 'Bagus', fair: 'Cukup', poor: 'Kurang', none: 'Belum cukup data' }

export const MIN_CARDS = 3

export function ratingOf(counts: Counts): Rating {
  if (counts.total < MIN_CARDS) return 'none'
  const score = scoreOf(counts)
  return score >= 1.5 ? 'good' : score >= 0.5 ? 'fair' : 'poor'
}

/** The Saran sentence. */
export function adviceOf(counts: Counts): string {
  if (counts.total < MIN_CARDS) return 'Belum cukup tugas di periode ini untuk dinilai.'
  const share = counts.done / counts.total
  const good = share >= 0.25
  const start = share >= 0.5 ? 'Penyelesaian baik' : good ? 'Penyelesaian cukup' : 'Penyelesaian masih sedikit'
  if (counts.late) {
    const late = `${counts.late} tugas lewat tenggat`
    const long = counts.lateLong === 0 ? '' : counts.lateLong === counts.late ? ' lebih dari 3 hari' : `, ${counts.lateLong} di antaranya lebih dari 3 hari`
    return `${start}${good ? ', tetapi' : ' dan'} ${late}${long}.`
  }
  if (counts.todo > counts.total / 2) return `${start}, tetapi banyak tugas belum punya tenggat; beri tenggat agar mudah dipantau.`
  return `${start}${good ? ', dan' : ', meski'} tidak ada yang terlambat.`
}

export type Blocker = { kind: 'notStarted' | 'inProgress'; cardId: number; roomId: number; name: string; days: number }

export const BLOCKER_DAYS = 7

/** The oldest open card never moved, and the oldest open card moved at least once, each at least 7 days old. */
export function blockersOf(rated: readonly Rated[], period: Period): Blocker[] {
  let notStarted: Blocker | null = null
  let inProgress: Blocker | null = null
  for (const { status, card } of rated) {
    if (status !== 'late' && status !== 'doing' && status !== 'todo') continue
    const moved = card.firstMoveAt !== null && card.firstMoveAt < period.cutoff
    const days = Math.floor((period.cutoff - (moved ? card.firstMoveAt! : card.createdAt)) / DAY)
    if (days < BLOCKER_DAYS) continue
    const blocker: Blocker = { kind: moved ? 'inProgress' : 'notStarted', cardId: card.id, roomId: card.roomId, name: card.name, days }
    if (moved) { if (!inProgress || days > inProgress.days) inProgress = blocker }
    else if (!notStarted || days > notStarted.days) notStarted = blocker
  }
  return [notStarted, inProgress].filter((blocker): blocker is Blocker => blocker !== null)
}

export type ChartUnit = 'day' | 'week'
/** One bar of the chart: cards finished in it, and cards that became late in it. */
export type ChartBar = { key: string; start: number; done: number; late: number }

/** The days (or Monday-weeks, clipped to the period) of the period up to the cut-off's day. */
export function barsOf(period: Period, unit: ChartUnit, timeZone: string): ChartBar[] {
  const bars: ChartBar[] = []
  let key = period.from
  while (key <= period.to && bars.length < 400) {
    const start = dayStart(key, timeZone)
    if (start >= period.cutoff && bars.length) break
    bars.push({ key, start, done: 0, late: 0 })
    key = unit === 'day' ? addDays(key, 1) : addDays(key, 7 - weekday(key))
  }
  return bars
}

export function chartOf(rated: readonly Rated[], period: Period, unit: ChartUnit, timeZone: string): ChartBar[] {
  const bars = barsOf(period, unit, timeZone)
  const barAt = (at: number) => {
    if (at < period.start || at >= period.cutoff) return null
    for (let index = bars.length - 1; index >= 0; index--) if (bars[index]!.start <= at) return bars[index]!
    return null
  }
  for (const { status, card } of rated) {
    if (status === 'blocked') continue
    const finished = finishedBy(card, period)
    if (status === 'done') { const bar = barAt(finished!); if (bar) bar.done++ }
    // Became late on its due date when it was not finished by then.
    if (card.dueAt !== null && (finished === null || finished > card.dueAt)) { const bar = barAt(card.dueAt); if (bar) bar.late++ }
  }
  return bars
}
