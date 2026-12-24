// A booking's status and what may be done with it (docs/armada/SPEC.md 5). Pure: used by the server and the browser.
// Time never writes: "Kedaluwarsa" and a booking that finished by itself are worked out when read.

/** Stored in the database. */
export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'finished'
/** Shown to people; also the ids of the list tabs. */
export type Shown = Status | 'expired'

export const SHOWN: { value: Shown; label: string }[] = [
  { value: 'pending', label: 'Menunggu' },
  { value: 'approved', label: 'Disetujui' },
  { value: 'finished', label: 'Selesai' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: 'expired', label: 'Kedaluwarsa' },
]
export const isShown = (value: unknown): value is Shown => SHOWN.some((item) => item.value === value)
export const shownLabel = (shown: Shown) => SHOWN.find((item) => item.value === shown)!.label

/** What a stored booking shows at `now`. Times are UTC ISO text, so they compare as text. */
export function shownStatus(booking: { status: Status; ends_at: string }, now: string): Shown {
  if (booking.ends_at > now) return booking.status
  return booking.status === 'pending' ? 'expired' : booking.status === 'approved' ? 'finished' : booking.status
}

/** The same rule as SQL, for bookings `b`: true when `b` shows `shown` at `now`. Each form can use the index on (status, ends_at). */
export function shownWhere(shown: Shown, now: string): { where: string; params: string[] } {
  if (shown === 'pending' || shown === 'approved') return { where: `(b.status = '${shown}' AND b.ends_at > ?)`, params: [now] }
  if (shown === 'expired') return { where: "(b.status = 'pending' AND b.ends_at <= ?)", params: [now] }
  if (shown === 'finished') return { where: "(b.status = 'finished' OR (b.status = 'approved' AND b.ends_at <= ?))", params: [now] }
  return { where: `(b.status = '${shown}')`, params: [] }
}

/** What people can do with a booking. `again` ("Pesan Ulang") makes a new booking and leaves this one as it is. */
export type Action = 'approve' | 'reject' | 'cancel' | 'finish' | 'change' | 'reopen' | 'again'

/** The table "Who may do what". The conditions about the car and other bookings are checked when the action runs. */
export function actionsFor(booking: { shown: Shown; starts_at: string }, viewer: { admin: boolean; own: boolean }, now: string): Action[] {
  const { admin, own } = viewer
  if (!admin && !own) return []
  const started = booking.starts_at <= now
  switch (booking.shown) {
    case 'pending': return admin ? ['approve', 'reject', 'change', 'cancel'] : ['cancel']
    case 'approved': return started ? (admin ? ['finish', 'change'] : ['finish']) : admin ? ['change', 'cancel'] : ['cancel']
    case 'rejected':
    case 'cancelled': return admin && !started ? ['reopen', 'again'] : ['again']
    case 'finished':
    case 'expired': return ['again']
  }
}
