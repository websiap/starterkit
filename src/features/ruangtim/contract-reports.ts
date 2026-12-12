// Types and input of Laporan Kinerja (phase 4). Shared by the routes, the server, and the browser. Pure.
import type { CompanyRole } from './access'
import { addDays } from './app/format'
import type { Failure } from './contract'
import { positiveId } from './contract'
import { dayValue } from './recurrence'
import type { Blocker, CardStatus, ChartBar, ChartUnit, Counts, Rating } from './reports'

export const REPORT_LIMITS = {
  /** Longest period, in days. */
  days: 366,
  /** Cards listed in a person's report. */
  cards: 1000,
} as const

export const STATUS_LABELS: Record<CardStatus, string> = { done: 'Selesai', late: 'Terlambat', doing: 'Sesuai jadwal', todo: 'Tanpa tenggat', blocked: 'Batal' }

export type ReportQuery = { from: string; to: string; roomId: number | null; unit: ChartUnit }

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD&room=&chart=day|week`. */
export function parseReportQuery(query: (name: string) => string | undefined): ReportQuery | Failure {
  const from = dayValue(query('from'))
  const to = dayValue(query('to'))
  if (!from || !to || to < from) return { error: 'Periode tidak valid.', status: 400 }
  if (addDays(from, REPORT_LIMITS.days - 1) < to) return { error: `Periode paling panjang ${REPORT_LIMITS.days} hari.`, status: 400 }
  const unit = query('chart') ?? 'day'
  if (unit !== 'day' && unit !== 'week') return { error: 'Grafik tidak valid.', status: 400 }
  const room = query('room')
  const roomId = room ? positiveId(room) : null
  if (room && !roomId) return { error: 'Ruang tidak valid.', status: 400 }
  return { from, to, roomId, unit }
}

export type ReportPerson = { id: number; fullName: string; role: CompanyRole }

/** Whom I may see a report of, and the rooms to filter by. */
export type ReportOptions = { people: ReportPerson[]; rooms: { id: number; name: string; archived: boolean }[]; team: boolean }

export type ReportPeriod = { from: string; to: string; start: number; end: number; cutoff: number }

/** One card in a person's report. */
export type ReportRow = {
  id: number
  name: string
  roomId: number
  roomName: string
  listName: string
  status: CardStatus
  dueAt: number | null
  /** When it was finished (Selesai only). */
  doneAt: number | null
  link: string
}

export type PersonReport = {
  person: ReportPerson
  period: ReportPeriod
  counts: Counts
  score: number
  rating: Rating
  advice: string
  blockers: (Blocker & { link: string })[]
  chart: ChartBar[]
  cards: ReportRow[]
  more: boolean
}

export type TeamRow = { person: ReportPerson; counts: Counts; score: number; rating: Rating }
export type TeamReport = { period: ReportPeriod; rows: TeamRow[] }
