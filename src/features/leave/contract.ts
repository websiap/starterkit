import { isIsoDate, plainObject, text } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'

export const LEAVE_TYPES = [
  { value: 'annual', label: 'Cuti tahunan' },
  { value: 'sick', label: 'Sakit' },
  { value: 'special', label: 'Izin khusus' },
] as const
export type LeaveType = (typeof LEAVE_TYPES)[number]['value']
export type LeaveStatus = 'pending' | 'approved' | 'rejected'
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }
export const leaveTypeLabel = (type: LeaveType) => LEAVE_TYPES.find((candidate) => candidate.value === type)?.label ?? type

export type LeaveRequest = {
  id: number
  type: LeaveType
  start_date: string
  end_date: string
  reason: string
  status: LeaveStatus
  /** The image itself is served at `/api/leave/:id/attachment`. */
  has_attachment: boolean
  created_at: string
  decided_at: string | null
}
export type AdminLeaveRequest = LeaveRequest & { user_id: number; username: string; name: string }
export type LeaveList = ListPage<LeaveRequest>

export type LeaveInput = Pick<LeaveRequest, 'type' | 'start_date' | 'end_date' | 'reason'>

export const LEAVE_LIMITS = { reason: 1000, maxDays: 90 } as const

const DAY_MS = 86_400_000
/** Number of days from `start` to `end`, both included. */
export const daysInclusive = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1

/** Validates the request fields (the attachment is checked separately). Returns null when anything is wrong. */
export function parseLeave(value: unknown): LeaveInput | null {
  const input = plainObject(value)
  if (!input) return null
  const reason = text(input.reason, LEAVE_LIMITS.reason, true)
  const { type, start_date, end_date } = input
  if (!reason || !LEAVE_TYPES.some((candidate) => candidate.value === type)) return null
  if (!isIsoDate(start_date) || !isIsoDate(end_date)) return null
  const days = daysInclusive(start_date, end_date)
  if (days < 1 || days > LEAVE_LIMITS.maxDays) return null
  return { type: type as LeaveType, start_date, end_date, reason }
}

export function parseDecision(value: unknown): 'approved' | 'rejected' | null {
  const status = plainObject(value)?.status
  return status === 'approved' || status === 'rejected' ? status : null
}
