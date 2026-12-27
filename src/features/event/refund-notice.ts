// Email to the organizer when a buyer asks for their money back (SPEC: "Email to the organizer"). Never the bank account:
// only the page behind sign-in shows it. The outbox itself says what was sent and what still waits, so nothing else is
// stored: `ref` holds the ids of the orders a mail is about. Runs inside the Durable Object.
import { isAddress } from '@/features/mail/contract'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { getSetting } from '@/features/settings/read'
import { organizerDesign } from './design'
import { rupiah } from './format'
import { layoutMail, type RenderedMail } from './mail-templates'
import { safeName } from './mails'
import { refundable } from './notices'

/** Each address gets at most one mail in this time: the requests in between go out together at the end of it. */
export const NOTICE_EVERY_MS = 60 * 60_000
/** A mail names this many orders, the newest; the dashboard has them all. */
export const NOTICE_ORDERS = 20
const MAX_ADMINS = 5
const REF = 'event:refund-notice:'
/** The first text after every ref that starts with REF, for a range on the index. */
const REF_END = 'event:refund-notice;'

/**
 * Who hears about it: the address in Pengaturan > Penyelenggara > Kontak, where buyers write too; without one, the active
 * Pengelola who signed in with Google, at the address Google verified. A Pengelola's password account has no address.
 */
export function noticeAddresses(sql: SqlStorage): string[] {
  const contact = (getSetting(sql, 'event.organizerContact') as string).split(/[\s,;:|/()<>]+/).map((word) => word.replace(/\.+$/, '')).find(isAddress)
  if (contact) return [contact]
  return sql.exec<{ email: string }>(`SELECT DISTINCT lower(profile_email) AS email FROM users WHERE role = 'admin' AND active = 1 AND profile_email <> ''
    AND EXISTS (SELECT 1 FROM auth_google_identities g WHERE g.user_id = users.id) ORDER BY id LIMIT ?`, MAX_ADMINS).toArray().map((row) => row.email).filter(isAddress)
}

/** Tells the organizer after the buyer's request is saved, in a transaction of its own: a problem here never undoes or fails the request. */
export function announceRefund(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, code: string, origin: string) {
  try { storage.transactionSync(() => queueRefundNotice(storage.sql, code, origin)) }
  catch (error) { console.error('Refund notice failed', error) }
}

/** Queues the mail about an order that waits for a refund, together with the requests not sent yet. */
export function queueRefundNotice(sql: SqlStorage, code: string, origin: string, now = Date.now()) {
  if (!mailEnabled(sql)) return
  const order = sql.exec<{ id: number }>(`SELECT id FROM event_orders WHERE code = ? AND status = 'needs_refund'`, code).toArray()[0]
  if (!order) return
  for (const to of noticeAddresses(sql)) {
    const mails = sql.exec<{ id: number; ref: string; status: string; at: number }>(`SELECT id, ref, status, coalesce(sent_at, claimed_at, next_attempt_at) AS at FROM mail_outbox
      WHERE ref >= ? AND ref < ? AND to_address = ?`, REF, REF_END, to).toArray()
    const waiting = mails.filter((mail) => mail.status === 'pending')
    const last = Math.max(...mails.filter((mail) => mail.status !== 'pending').map((mail) => mail.at))
    const ids = [...new Set([...waiting.flatMap((mail) => mail.ref.slice(REF.length).split(',').map(Number)), order.id])]
    // One that waits keeps its turn, so new requests never push it back.
    const due = waiting.length ? Math.min(...waiting.map((mail) => mail.at)) : Math.max(now, last + NOTICE_EVERY_MS)
    for (const mail of waiting) sql.exec('DELETE FROM mail_outbox WHERE id = ?', mail.id)
    // The outbox tries a mail from the time it is given.
    enqueueMail(sql, { to, ref: REF + ids.join(','), ...compose(sql, ids, origin) }, due)
  }
}

type Row = { id: number; code: string; event_id: number; title: string; name: string; paid_at: string | null; total: number; refunded: number }

function compose(sql: SqlStorage, ids: number[], origin: string): RenderedMail {
  const orders = sql.exec<Row>(`SELECT o.id, o.code, o.event_id, e.title, o.name, o.paid_at, o.total, o.refunded FROM json_each(?) j CROSS JOIN event_orders o ON o.id = j.value JOIN events e ON e.id = o.event_id
    WHERE o.status = 'needs_refund' ORDER BY o.id`, JSON.stringify(ids.slice(-NOTICE_ORDERS))).toArray()
    .map((order) => ({ ...order, name: safeName(order.name), due: rupiah(refundable(order)), url: `${origin}/app/acara/${order.event_id}/pesanan?buka=${order.id}` }))
  const frame = {
    rows: [] as [string, string][], notes: [], organizer: getSetting(sql, 'site.title') as string, accent: organizerDesign(sql).accent ?? '#296c4e',
    footer: ['Rekening tujuan tidak ditulis di email ini. Anda melihatnya di halaman pesanan, setelah masuk.', 'Permintaan yang datang berdekatan digabung: paling banyak satu email per jam.'],
  }
  const [first] = orders
  if (ids.length === 1 && first) {
    return layoutMail(`Permintaan refund ${first.code}: ${first.title}`, 'Pembeli meminta refund', [
      `${first.name} tidak bisa hadir di ${first.title} setelah jadwalnya berubah. Pesanannya sudah batal, dan uangnya perlu Anda kembalikan.`,
      'Buka pesanannya untuk melihat rekening tujuan. Setelah uangnya Anda kirim, tekan “Catat refund”.',
    ], [{ label: 'Buka pesanan', url: first.url }], { ...frame, rows: [['Pesanan', first.code], ['Acara', first.title], ['Pemesan', first.name], ['Perlu dikembalikan', first.due]] })
  }
  const more = ids.length - Math.min(ids.length, NOTICE_ORDERS)
  return layoutMail(`${ids.length} permintaan refund baru`, `${ids.length} pembeli meminta refund`, [
    'Mereka tidak bisa hadir setelah jadwal berubah. Pesanannya sudah batal, dan uangnya perlu Anda kembalikan. Yang sudah Anda catat refundnya tidak perlu diproses lagi.',
    ...orders.map((order) => `${order.code} · ${order.name} · ${order.due}\n${order.title}\n${order.url}`),
    ...(more > 0 ? [`Dan ${more} permintaan lain. Semuanya ada di dasbor.`] : []),
  ], [{ label: 'Buka dasbor', url: `${origin}/app` }], frame)
}
