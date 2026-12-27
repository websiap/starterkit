/** @jsxImportSource react */
// Order and attendee statuses as badges, one fixed color per status everywhere, and the timeline's wording.
import { Badge } from '@/ui/components/badge'
import { ATTENDEE_STATUS_LABELS, ORDER_STATUS_LABELS, type AttendeeStatus, type OrderStatus, type OrderSummary } from '../../contract'
import { formatTime } from '../format'
import type { Timezone } from '../../recurrence'

const ORDER_TONES: Record<OrderStatus, 'success' | 'warning' | 'secondary' | 'outline' | 'destructive'> = {
  reserved: 'outline', awaiting_payment: 'warning', awaiting_transfer: 'warning', completed: 'success', cancelled: 'secondary', expired: 'secondary', needs_refund: 'destructive',
}

/** "Direservasi sampai 14.05", "Pembayaran dilaporkan", "Selesai", plus "Refund sebagian/penuh" when money went back. */
export function OrderStatusBadge({ order, timezone }: { order: Pick<OrderSummary, 'status' | 'reserved_until' | 'payment_reported_at' | 'refund'>; timezone: Timezone }) {
  const label = order.status === 'reserved' && order.reserved_until ? `Direservasi sampai ${formatTime(order.reserved_until, timezone)}`
    : order.status === 'awaiting_transfer' && order.payment_reported_at ? 'Pembayaran dilaporkan'
      : ORDER_STATUS_LABELS[order.status]
  return <span className="inline-flex flex-wrap gap-1">
    <Badge variant={ORDER_TONES[order.status]}>{label}</Badge>
    {order.refund !== 'none' && <Badge variant="outline">{order.refund === 'full' ? 'Refund penuh' : 'Refund sebagian'}</Badge>}
  </span>
}

const ATTENDEE_TONES: Record<AttendeeStatus, 'success' | 'warning' | 'secondary'> = { active: 'success', unpaid: 'warning', cancelled: 'secondary' }
export const AttendeeStatusBadge = ({ status }: { status: AttendeeStatus }) => <Badge variant={ATTENDEE_TONES[status]}>{ATTENDEE_STATUS_LABELS[status]}</Badge>

export const ORDER_STATUS_OPTIONS = (Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((value) => ({ value, label: ORDER_STATUS_LABELS[value] }))
export const ATTENDEE_STATUS_OPTIONS = (Object.keys(ATTENDEE_STATUS_LABELS) as AttendeeStatus[]).map((value) => ({ value, label: ATTENDEE_STATUS_LABELS[value] }))

/** What each timeline entry (`event_order_log.action`) means. Unknown actions show as they are. */
export const LOG_LABELS: Record<string, string> = {
  created: 'Pesanan dibuat', details: 'Data pemesan diisi', awaiting_payment: 'Pembayaran online dimulai', awaiting_transfer: 'Memilih transfer manual',
  payment_failed: 'Pembayaran gagal', payment_reported: 'Pembeli melaporkan sudah transfer', paid: 'Lunas', completed: 'Selesai', payment: 'Pembayaran diterima',
  duplicate_payment: 'Pembayaran ganda', amount_mismatch: 'Nominal pembayaran tidak cocok', expired: 'Kedaluwarsa', cancelled: 'Dibatalkan',
  needs_refund: 'Perlu refund', email_resent: 'Email dikirim ulang', refunded: 'Refund dicatat', edited: 'Data pemesan diubah', override: 'Melewati kuota',
  attendees_renamed: 'Nama peserta diubah pembeli', attendee_edited: 'Data peserta diubah', attendee_cancelled: 'Peserta dibatalkan', date_moved: 'Jadwal berubah', date_cancelled: 'Tanggal dibatalkan',
  declined: 'Pembeli tidak bisa hadir', refund_target: 'Tujuan refund diisi', ticket_changed: 'Tiket peserta diganti',
}

/** "pembeli", "sistem", "duitku", or the staff account's username. */
export const actorLabel = (actor: string) => actor === 'pembeli' ? 'Pembeli' : actor === 'sistem' ? 'Sistem' : actor.startsWith('duitku') ? 'Duitku' : actor
