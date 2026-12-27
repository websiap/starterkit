// Email to the buyer about their order (SPEC: "Email"), through the starter's `mail` outbox: a mail is queued by the
// write that changes the order, so one never goes out for a change that was not saved, and the plugin's alarm delivers
// it. Nothing is queued while the admin has not set up SMTP, or when the order has no email. Also the templates'
// storage: an event's own, else the organizer's for all events (`event_id` NULL), else the built-in text. Runs inside
// the Durable Object; reads the order as it is after the change.
import { isAddress } from '@/features/mail/contract'
import { enqueueMail, mailEnabled, mailStatus } from '@/features/mail/server'
import { getSetting } from '@/features/settings/read'
import { eventSettings, type OrderMail, type OrderMailKind } from './contract'
import { designOf, organizerDesign } from './design'
import { formatRange, rupiah } from './format'
import { DEFAULT_MAILS, MAIL_KINDS, renderMail, type MailFrame, type MailTemplate, type MailTemplateList, type MailTemplateSource, type MailValues, type RenderedMail } from './mail-templates'
import { HOLDS } from './holds'
import { changesOf, closedBy, noticeFor, refundable, type ChangeRow } from './notices'
import { toUtc, type Timezone } from './recurrence'

type EventPart = { title: string; timezone: Timezone; location_type: 'venue' | 'online'; venue_name: string; venue_address: string; settings: string; design: string }
type Order = EventPart & {
  id: number; event_id: number; code: string; token: string; origin: string; status: string; name: string; email: string; total: number; refunded: number; paid_at: string | null
  reserved_until: string | null; starts_at: string; ends_at: string; label: string | null; tickets: number
  /** The date moved since the buyer ordered; and the organizer's reason for a move or a cancellation. */
  moved: { starts_at: string; ends_at: string; refund_until: string | null } | null; reason: string
  items: { name: string; quantity: number }[]
}

// ---- Templates ----

type TemplateRow = { event_id: number | null; kind: OrderMailKind; enabled: number; subject: string; heading: string; body: string; button: string }

/** The template a kind of email uses for an event; `eventId` null reads the one for all events. */
function templateOf(sql: SqlStorage, eventId: number | null, kind: OrderMailKind): { template: MailTemplate; source: MailTemplateSource } {
  const row = sql.exec<TemplateRow>(`SELECT event_id, kind, enabled, subject, heading, body, button FROM event_mail_templates
    WHERE kind = ? AND (event_id IS NULL OR event_id = ?) ORDER BY event_id IS NULL LIMIT 1`, kind, eventId).toArray()[0]
  if (!row) return { template: DEFAULT_MAILS[kind], source: 'default' }
  const { subject, heading, body, button } = row
  return { template: { enabled: row.enabled === 1, subject, heading, body, button }, source: row.event_id === null ? 'global' : 'event' }
}

const eventExists = (sql: SqlStorage, eventId: number | null) => eventId === null || sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length > 0

/** Every template as it applies to an event, or (null) to all events. Null when the event does not exist. */
export function listMailTemplates(sql: SqlStorage, eventId: number | null): MailTemplateList | null {
  if (!eventExists(sql, eventId)) return null
  return { mail_ready: mailEnabled(sql), templates: MAIL_KINDS.map((kind) => ({ kind, ...templateOf(sql, eventId, kind) })) }
}

/** Saves an event's own template, or (null) the one for all events. False when the event does not exist. */
export function saveMailTemplate(sql: SqlStorage, eventId: number | null, kind: OrderMailKind, input: MailTemplate): boolean {
  if (!eventExists(sql, eventId)) return false
  resetMailTemplate(sql, eventId, kind)
  sql.exec('INSERT INTO event_mail_templates (event_id, kind, enabled, subject, heading, body, button) VALUES (?, ?, ?, ?, ?, ?, ?)',
    eventId, kind, input.enabled ? 1 : 0, input.subject, input.heading, input.body, input.button)
  return true
}

/** Takes the template away: an event follows the one for all events again, and that one the built-in text. */
export function resetMailTemplate(sql: SqlStorage, eventId: number | null, kind: OrderMailKind): boolean {
  if (!eventExists(sql, eventId)) return false
  sql.exec('DELETE FROM event_mail_templates WHERE event_id IS ? AND kind = ?', eventId, kind)
  return true
}

/** A duplicated event keeps its own templates. */
export function copyMailTemplates(sql: SqlStorage, from: number, to: number) {
  sql.exec(`INSERT INTO event_mail_templates (event_id, kind, enabled, subject, heading, body, button)
    SELECT ?, kind, enabled, subject, heading, body, button FROM event_mail_templates WHERE event_id = ?`, to, from)
}

/** A template being edited, filled with a made-up order of the event (or of a made-up event). Null for a missing event. */
export function previewMail(sql: SqlStorage, eventId: number | null, kind: OrderMailKind, template: MailTemplate, origin: string, now = Date.now()): RenderedMail | null {
  const event = eventId === null ? null : sql.exec<EventPart>('SELECT title, timezone, location_type, venue_name, venue_address, settings, design FROM events WHERE id = ?', eventId).toArray()[0]
  if (event === undefined) return null
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()
  const date = eventId === null ? undefined : sql.exec<{ starts_at: string; ends_at: string; label: string | null }>(
    `SELECT starts_at, ends_at, label FROM event_dates WHERE event_id = ? AND status = 'active' ORDER BY ends_at <= ?, starts_at LIMIT 1`, eventId, at(0)).toArray()[0]
  const shown = date ?? { starts_at: at(24 * 14), ends_at: at(24 * 14 + 3), label: null }
  const weekEarlier = (instant: string) => new Date(Date.parse(instant) - 7 * 86_400_000).toISOString()
  return compose(sql, {
    ...(event ?? { title: 'Contoh Acara', timezone: 'Asia/Jakarta', location_type: 'venue', venue_name: 'Gedung Serbaguna', venue_address: 'Jl. Contoh No. 1', settings: '{}', design: '{}' }),
    ...shown, moved: kind === 'rescheduled' ? { starts_at: weekEarlier(shown.starts_at), ends_at: weekEarlier(shown.ends_at), refund_until: toUtc(at(24 * 7).slice(0, 10), '23:59', event?.timezone ?? 'Asia/Jakarta') } : null,
    reason: kind === 'rescheduled' ? 'Gedungnya baru bisa dipakai pada tanggal itu.' : kind === 'date_cancelled' ? 'Pembicara sakit dan belum ada penggantinya.' : '',
    id: 0, event_id: 0, code: 'AC-CONTOH', token: 'contoh', origin, status: kind === 'refunded' || kind === 'rescheduled' ? 'completed' : kind, paid_at: kind === 'transfer' ? null : at(-24), name: 'Budi Santoso', email: '', total: 150_000,
    refunded: kind === 'refunded' ? 50_000 : kind === 'cancelled' ? 150_000 : 0, reserved_until: at(24), tickets: 2, items: [{ name: 'Reguler', quantity: 2 }],
  }, kind, template, 0, 'Rekening tujuan dan nama pemiliknya tampil di sini.')
}

/** Kirim tes: the template being edited to `to`, with "[Tes]" before the subject. Null for a missing event. */
export function sendTestMail(sql: SqlStorage, eventId: number | null, kind: OrderMailKind, template: MailTemplate, to: unknown, origin: string): true | string | null {
  if (!isAddress(to)) return 'Isi alamat email tujuan yang valid.'
  if (!mailEnabled(sql)) return 'Email belum aktif. Atur SMTP di Pengaturan dulu.'
  const mail = previewMail(sql, eventId, kind, template, origin)
  if (!mail) return null
  enqueueMail(sql, { to, subject: `[Tes] ${mail.subject}`.slice(0, 300), text: mail.text, html: mail.html, ref: `event:test:${kind}` })
  return true
}

// ---- Sending ----

const refOf = (orderId: number, kind: OrderMailKind) => `event:order:${orderId}:${kind}`

/**
 * Queues an order mail. `amount`: what was just refunded. `force` sends one whose template is turned off (a staff
 * member asked for it). Returns whether one was queued.
 */
export function queueOrderMail(sql: SqlStorage, orderId: number, kind: OrderMailKind, { amount = 0, force = false } = {}): boolean {
  if (!mailEnabled(sql)) return false
  const row = sql.exec<Omit<Order, 'items' | 'moved' | 'reason'> & { date_id: number; date_change_id: number | null }>(`SELECT o.id, o.date_id, o.date_change_id, o.paid_at, o.event_id, o.code, o.token, o.origin, o.status, o.name, o.email, o.total, o.refunded, o.reserved_until,
      e.title, e.timezone, e.location_type, e.venue_name, e.venue_address, e.settings, e.design, d.starts_at, d.ends_at, d.label,
      (SELECT count(*) FROM event_attendees a WHERE a.order_id = o.id AND a.status = 'active') AS tickets
    FROM event_orders o JOIN events e ON e.id = o.event_id JOIN event_dates d ON d.id = o.date_id WHERE o.id = ?`, orderId).toArray()[0]
  if (!row || !isAddress(row.email)) return false
  const { template } = templateOf(sql, row.event_id, kind)
  if (!template.enabled && !force) return false
  const items = sql.exec<{ name: string; quantity: number }>('SELECT name, quantity - cancelled AS quantity FROM event_order_items WHERE order_id = ? AND quantity > cancelled ORDER BY id', orderId).toArray()
  const moved = noticeFor(changesOf(sql, row.date_id), row.id, row)
  const closed = closedBy(sql, row.date_change_id)
  const reason = kind === 'date_cancelled' ? closed?.reason ?? '' : moved?.reason ?? ''
  enqueueMail(sql, { to: row.email, ref: refOf(orderId, kind), ...compose(sql, { ...row, ...closed?.times, items, moved, reason }, kind, template, amount) })
  return true
}

/** Whether buyers get this kind of email by itself: mail is set up, and the template is on. */
export const mailsBuyers = (sql: SqlStorage, eventId: number, kind: OrderMailKind) => mailEnabled(sql) && templateOf(sql, eventId, kind).template.enabled

/** How many emails about moved or cancelled dates one step queues. The alarm sends them before it queues more. */
export const CHANGE_MAIL_BATCH = 50

export const changeMailsWaiting = (sql: SqlStorage) => sql.exec('SELECT 1 FROM event_date_changes WHERE mail_done = 0 LIMIT 1').toArray().length > 0

/**
 * Queues the next emails about dates that moved or were cancelled. Short on purpose: it runs in the alarm, one step at a
 * time, so 1,000 orders never hold the write lock at once. A date moved again before its turn is told once, by the later move.
 */
export function queueChangeMails(sql: SqlStorage, now = new Date().toISOString()) {
  let left = CHANGE_MAIL_BATCH
  while (left > 0) {
    const change = sql.exec<ChangeRow>('SELECT * FROM event_date_changes WHERE mail_done = 0 ORDER BY id LIMIT 1').toArray()[0]
    if (!change) return
    const kind = change.kind === 'moved' ? 'rescheduled' : 'date_cancelled'
    const replaced = change.kind === 'moved' && sql.exec(`SELECT 1 FROM event_date_changes WHERE date_id = ? AND id > ? AND kind = 'moved' AND notify = 1 LIMIT 1`, change.date_id, change.id).toArray().length > 0
    const orders = replaced ? [] : change.kind === 'moved'
      ? sql.exec<{ id: number }>(`SELECT o.id FROM event_orders o WHERE o.date_id = ? AND o.id > ? AND o.id <= ? AND o.email != '' AND o.status IN ('completed', 'awaiting_transfer') AND ${HOLDS} ORDER BY o.id LIMIT ?`,
        change.date_id, change.mail_cursor, change.last_order_id, now, left).toArray()
      : sql.exec<{ id: number }>(`SELECT o.id FROM event_orders o WHERE o.date_id = ? AND o.id > ? AND o.date_change_id = ? AND o.email != '' AND o.payment_method IS NOT NULL ORDER BY o.id LIMIT ?`,
        change.date_id, change.mail_cursor, change.id, left).toArray()
    for (const { id } of orders) {
      dropWaitingMail(sql, id, kind)
      queueOrderMail(sql, id, kind)
    }
    sql.exec('UPDATE event_date_changes SET mail_cursor = ?, mail_done = ? WHERE id = ?', orders.at(-1)?.id ?? change.mail_cursor, orders.length < left ? 1 : 0, change.id)
    left -= orders.length
  }
}

/** Takes a mail that still waits (for its first try or the next) out of the outbox: a new one replaces it. */
export function dropWaitingMail(sql: SqlStorage, orderId: number, kind: OrderMailKind) {
  sql.exec(`DELETE FROM mail_outbox WHERE ref = ? AND status = 'pending'`, refOf(orderId, kind))
}

/** The order's mails of the last 30 days (the outbox keeps no longer), newest first: the latest of each kind. */
export function orderMails(sql: SqlStorage, orderId: number): OrderMail[] {
  return MAIL_KINDS.flatMap((kind) => {
    const mail = mailStatus(sql, refOf(orderId, kind))
    return mail ? [{ kind, status: mail.status, attempts: mail.attempts, error: mail.lastError, created_at: new Date(mail.createdAt).toISOString(), sent_at: mail.sentAt === null ? null : new Date(mail.sentAt).toISOString() }] : []
  }).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Fills the template from the order. `instructions`: what a preview shows when none are saved. */
function compose(sql: SqlStorage, order: Order, kind: OrderMailKind, template: MailTemplate, amount: number, instructions = ''): RenderedMail {
  const page = order.origin ? `${order.origin}/pesanan/${order.code}` : ''
  const token = `?t=${encodeURIComponent(order.token)}`
  const organizer = getSetting(sql, 'site.title') as string
  const contact = getSetting(sql, 'event.organizerContact') as string
  const schedule = formatRange(order.starts_at, order.ends_at, order.timezone) + (order.label ? ` · ${order.label}` : '')
  const location = order.location_type === 'online' ? 'Online' : [order.venue_name, order.venue_address].filter(Boolean).join(', ') || 'Akan diumumkan'
  const items = order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')
  const total = order.total === 0 ? 'Gratis' : rupiah(order.total)
  const due = refundable(order)
  const refund = amount || (kind === 'refund_requested' ? due : order.refunded)
  const until = kind === 'rescheduled' ? order.moved?.refund_until ?? null : null
  // Money comes back when the order ended, or if the buyer asks for it.
  const returns = due > 0 && (kind === 'date_cancelled' || until !== null)
  const values: MailValues = {
    nama_pemesan: safeName(order.name), kode_pesanan: order.code, acara: order.title, jadwal: schedule, lokasi: location, isi_pesanan: items, total, penyelenggara: organizer, kontak: contact,
    link_pesanan: page && page + token, link_tiket: kind === 'completed' && page && order.tickets ? `${page}/tiket/semua${token}` : '',
    jumlah_tiket: order.tickets ? `${order.tickets} tiket` : '', jumlah_dibayar: order.total > 0 ? rupiah(order.total) : '',
    info_online: order.location_type === 'online' ? 'Tautan untuk bergabung ada di halaman pesanan.' : '',
    batas_bayar: order.reserved_until ? formatRange(order.reserved_until, null, order.timezone) : '',
    instruksi_transfer: eventSettings(order.settings).transfer_instructions || getSetting(sql, 'event.transferInstructions') as string || instructions,
    jumlah_refund: refund > 0 ? rupiah(refund) : '', info_tiket: order.status === 'completed' && order.tickets ? 'Tiket Anda tetap berlaku.' : '',
    jadwal_lama: order.moved ? formatRange(order.moved.starts_at, order.moved.ends_at, order.timezone) : '', alasan: order.reason, batas_refund: until ? formatRange(until, null, order.timezone) : '',
    info_refund: returns ? `Uang Anda sebesar ${rupiah(due)} akan dikembalikan oleh penyelenggara.${kind === 'date_cancelled' ? ' Buka halaman pesanan untuk mengisi rekening tujuannya.' : ''}` : '',
  }
  const frame: MailFrame = {
    rows: [['Pesanan', order.code], ['Acara', order.title], ...(order.moved ? [['Jadwal lama', formatRange(order.moved.starts_at, order.moved.ends_at, order.timezone)] as [string, string]] : []),
      [order.moved ? 'Jadwal baru' : 'Jadwal', schedule], ...(kind === 'rescheduled' && order.status === 'awaiting_transfer' && order.reserved_until ? [['Transfer sebelum', formatRange(order.reserved_until, null, order.timezone)] as [string, string]] : []), ['Lokasi', location], ...(items ? [['Isi pesanan', items] as [string, string]] : []), ['Total', total]],
    // Without a link (an order from before emails), the buyer still has the one from checkout.
    notes: page ? [] : ['Buka pesanan dari tautan yang Anda simpan, atau cari dengan kode pesanan di situs kami.'],
    organizer, accent: designOf(order.design).accent ?? organizerDesign(sql).accent ?? '#296c4e',
    footer: [contact && `Butuh bantuan? Hubungi ${organizer}: ${contact}`, 'Tautan di email ini khusus untuk Anda. Jangan bagikan ke orang lain.'].filter(Boolean),
  }
  return renderMail(template, values, frame)
}

/** Anyone may order with someone else's address, so a name that carries a link is left out of the mail. */
export const safeName = (name: string) => !name || /[:/@]|www\.|\.[a-z]{2,}/i.test(name) ? 'Pemesan' : name
