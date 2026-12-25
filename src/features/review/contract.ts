import type { AdminOvertime } from '@/features/overtime/contract'
import { isId, plainObject, text } from '@/features/common/contract'
import { CORRECTION_NOTE_MAX, isLocalDateTime } from '@/features/reports/contract'

// Shared by client and server: no React, Hono, or database imports.
// What an admin has to look at (docs/absensi/SPEC.md, "Exceptions"): punches made outside the work area, problems employees
// report, and overtime that was never finished.

export type PunchKind = 'check-in' | 'check-out' | 'overtime-start' | 'overtime-finish'
export const PUNCH_LABELS: Record<PunchKind, string> = { 'check-in': 'Check-in', 'check-out': 'Check-out', 'overtime-start': 'Mulai lembur', 'overtime-finish': 'Selesai lembur' }

export const REVIEW_NOTE_MAX = CORRECTION_NOTE_MAX
export const OUTSIDE_REASONS = [
  { value: 'duty', label: 'Tugas di luar kantor' },
  { value: 'gps', label: 'Lokasi HP meleset' },
  { value: 'other', label: 'Lainnya' },
] as const
export type OutsideReason = (typeof OUTSIDE_REASONS)[number]['value']
export const outsideLabel = (reason: OutsideReason) => OUTSIDE_REASONS.find((item) => item.value === reason)!.label
/** Why an employee punches outside every radius. The note is required for `other`. */
export type Outside = { reason: OutsideReason; note: string }

export function parseOutside(value: unknown): Outside | null {
  const input = plainObject(value)
  const reason = OUTSIDE_REASONS.find((item) => item.value === input?.reason)?.value
  const note = text(input?.note ?? '', REVIEW_NOTE_MAX, reason === 'other')
  return reason && note !== null ? { reason, note } : null
}

/** What a punch answers when it was sent to an admin instead of recorded. */
export type Requested = { requested: { id: number; kind: PunchKind; at: string } }
export const isRequested = (value: unknown): value is Requested => plainObject(value)?.requested !== undefined

/** A check-in or start of overtime that waits for an admin, and the check-out or finish sent after it. */
export type WaitingOpening = { id: number; date: string; at: string; closing: { id: number; at: string } | null }

export const PROBLEMS = [
  { value: 'location', label: 'Lokasi tidak terbaca' },
  { value: 'camera', label: 'Kamera tidak bisa dibuka' },
  { value: 'face', label: 'Wajah tidak dikenali' },
  { value: 'forgot-in', label: 'Lupa check-in' },
  { value: 'forgot-out', label: 'Lupa check-out' },
  { value: 'other', label: 'Masalah lain' },
] as const
export type Problem = (typeof PROBLEMS)[number]['value']
export const problemLabel = (problem: Problem) => PROBLEMS.find((item) => item.value === problem)!.label

export const PROBLEM_LIMITS = { message: 300, device: 100, attempts: 9999, open: 5, days: 45 } as const
/** `at` is the wall-clock time the employee says they came or left, `YYYY-MM-DDTHH:MM`; null means now. The rest is filled in by the app. */
export type ProblemInput = { problem: Problem; at: string | null; note: string; message: string; attempts: number; first_at: string | null; last_at: string | null; device: string }

const instant = (value: unknown) => typeof value === 'string' && value.length <= 30 && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null

export function parseProblem(value: unknown): ProblemInput | null {
  const input = plainObject(value)
  const problem = PROBLEMS.find((item) => item.value === input?.problem)?.value
  if (!input || !problem) return null
  const at = input.at === null || input.at === undefined || input.at === '' ? null : input.at
  if (at !== null && !isLocalDateTime(at)) return null
  if (at === null && (problem === 'forgot-in' || problem === 'forgot-out')) return null
  const note = text(input.note ?? '', REVIEW_NOTE_MAX, problem === 'other')
  const message = text(input.message ?? '', PROBLEM_LIMITS.message)
  const device = text(input.device ?? '', PROBLEM_LIMITS.device)
  if (note === null || message === null || device === null) return null
  const attempts = isId(input.attempts) ? Math.min(input.attempts, PROBLEM_LIMITS.attempts) : 1
  return { problem, at, note, message, device, attempts, first_at: instant(input.first_at), last_at: instant(input.last_at) }
}

/** What the employee sent in the last days and what became of it, for their home screen. */
export type Submission = { id: string; label: string; at: string; status: 'pending' | 'approved' | 'rejected' | 'resolved' | 'dismissed'; note: string }

export type ReviewPunch = {
  id: number; kind: PunchKind; at: string; latitude: number; longitude: number; accuracy: number | null
  location_name: string | null; radius_m: number | null; distance_m: number
  /** Null for a check-out that was only sent along because its check-in waits. */
  reason: OutsideReason | null
  note: string
  photo: boolean
  face: number | null
}
export type ReviewRequest = ReviewPunch & {
  user_id: number; name: string; username: string; date: string; shift_start: string | null; shift_end: string | null; instruction: string
  status: 'pending' | 'approved' | 'rejected'; decided_by: string | null; decided_at: string | null; decision_note: string
  /** The check-out (or end of overtime) that is decided together with it. */
  closing: ReviewPunch | null
}
export type ReviewProblem = {
  id: number; user_id: number; name: string; username: string; problem: Problem; date: string; at: string; note: string; message: string
  attempts: number; first_at: string | null; last_at: string | null; device: string; created_at: string
  /** The attendance the employee has on that date, if any. */
  attendance: { id: number; check_in_at: string; check_out_at: string | null } | null
}
export type ReviewList = { requests: ReviewRequest[]; problems: ReviewProblem[]; overtime: AdminOvertime[] }

/** `closing_id` is the check-out the admin saw with the request, so one that arrives in the meantime is never decided unseen. */
export type RequestDecision = { status: 'approved' | 'rejected'; note: string; closing_id: number | null }
export function parseRequestDecision(value: unknown): RequestDecision | null {
  const input = plainObject(value)
  if (!input || (input.status !== 'approved' && input.status !== 'rejected')) return null
  const note = text(input.note ?? '', REVIEW_NOTE_MAX, input.status === 'rejected')
  const closing = input.closing_id ?? null
  return note !== null && (closing === null || isId(closing)) ? { status: input.status, note, closing_id: closing } : null
}

export type ProblemDecision = { status: 'resolved' | 'dismissed'; note: string }
export function parseProblemDecision(value: unknown): ProblemDecision | null {
  const input = plainObject(value)
  if (!input || (input.status !== 'resolved' && input.status !== 'dismissed')) return null
  const note = text(input.note ?? '', REVIEW_NOTE_MAX, input.status === 'dismissed')
  return note === null ? null : { status: input.status, note }
}
