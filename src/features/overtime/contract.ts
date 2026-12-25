import { plainObject, text } from '@/features/common/contract'
import type { WaitingOpening } from '@/features/review/contract'
import { isLocalDateTime, parseReason } from '@/features/reports/contract'

// Shared by client and server: no React, Hono, or database imports.
// "Lembur insidental": overtime the employee starts and finishes on their own, with a selfie and a GPS fix each time (the old
// app's tb_simks). Overtime that follows from the attendance itself (after the shift end, or on a day off) is computed per
// attendance row instead; see features/attendance/hours.ts.

export type OvertimeRecord = {
  id: number
  /** Local date the session started on. */
  date: string
  /** What the work is and who asked for it. */
  instruction: string
  detail: string
  start_at: string | null
  end_at: string | null
  /** Whether a selfie is stored. The image itself is served at `/api/overtime/:id/start` and `/end`. */
  start_photo: boolean
  end_photo: boolean
}
/** `waiting`: a start without a `record` yet (with the end sent after it), or the end of `record`, that an admin still has to approve. */
export type OvertimeToday = { date: string; record: OvertimeRecord | null; waiting: { start: WaitingOpening | null; finish: { id: number; at: string } | null } }
export type AdminOvertime = OvertimeRecord & { user_id: number; username: string; name: string; /** An admin changed its times. */ corrected: boolean }
export type OvertimeAudit = { id: number; created_at: string; admin: string | null; note: string; before_start: string | null; before_end: string | null; after_start: string; after_end: string | null }
export type OvertimeDetail = AdminOvertime & { audit: OvertimeAudit[] }
/** Times are wall-clock in the app timezone, `YYYY-MM-DDTHH:MM`. */
export type OvertimeCorrection = { start: string; end: string | null; note: string }

export const OVERTIME_LIMITS = { instruction: 500, detail: 500 } as const
export const OVERTIME_PHOTO_KINDS = ['start', 'end'] as const
export type OvertimePhotoKind = (typeof OVERTIME_PHOTO_KINDS)[number]

export type OvertimeStart = { instruction: string; detail: string }

export function parseOvertimeStart(value: unknown): OvertimeStart | null {
  const input = plainObject(value)
  if (!input) return null
  const instruction = text(input.instruction, OVERTIME_LIMITS.instruction, true)
  const detail = text(input.detail ?? '', OVERTIME_LIMITS.detail)
  return instruction && detail !== null ? { instruction, detail } : null
}

export function parseOvertimeCorrection(value: unknown): OvertimeCorrection | null {
  const input = plainObject(value)
  if (!input) return null
  const note = parseReason(input.note)
  const { start, end } = input
  return note && isLocalDateTime(start) && (end === null || isLocalDateTime(end)) ? { start, end, note } : null
}
