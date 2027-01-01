// Email notifications (Durable Object only): the Template Email pages' storage, and queueing a template's email in
// the transaction that writes what it is about. The starter's `mail` outbox delivers it (`mailDeliver` after the
// write). Nothing is queued while mail is off; staff emails go to every active staff account's profile email.
import type { ListPage } from '@/features/list/contract'
import { isAddress } from '@/features/mail/contract'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { getSetting } from '@/features/settings/server'
import type { FieldErrors } from './contract'
import { EMAIL_TEMPLATES, emailDefinition, type EmailDefinition, type EmailKey, type EmailLogDetail, type EmailLogRow, type EmailTemplateInput, type EmailTemplateView } from './email-templates'
import { general } from './general'
import type { AdminOrder } from './order'
import { getAdminOrder } from './order-admin'
import { reviewsOn } from './reviews'
import { orderVariables, renderOrderTemplate, renderTemplate, type TemplateVariables } from './templates'
import { trackingLink } from './tracking-link'
import { WHATSAPP_LIMITS, type OrderWhatsapp, type WhatsappTemplate, type WhatsappTemplateInput } from './whatsapp'

/** Who acts and where the store lives: links in emails need the origin. `email: false` is Kirim Email unticked. */
export type Notify = { origin: string; actorId: number | null; email: boolean }
export const notifyBuyer = (origin: string): Notify => ({ origin, actorId: null, email: true })

type Row = { key: string; subject: string; body: string; enabled: number }

function view(def: EmailDefinition, row: Row | undefined): EmailTemplateView {
  return { ...def, required: !!def.required, subject: row?.subject ?? def.subject, body: row?.body ?? def.body, enabled: def.required ? true : row ? !!row.enabled : !def.defaultOff, custom: !!row }
}

const REDEMPTION_TEMPLATE_KEYS = new Set<EmailKey>(['redemption_approved', 'redemption_rejected', 'redemption_done', 'staff_redemption_new'])

export function listEmailTemplates(sql: SqlStorage): { templates: EmailTemplateView[]; mailEnabled: boolean; staffEmails: string[] } {
  const rows = new Map(sql.exec<Row>('SELECT key, subject, body, enabled FROM shopkit_email_templates').toArray().map((r) => [r.key, r]))
  const pointsOn = getSetting(sql, 'shopkit.points')
  const saldoOnly = getSetting(sql, 'shopkit.pointsUse') === 'balance'
  const affiliateOn = getSetting(sql, 'shopkit.affiliate')
  return {
    templates: EMAIL_TEMPLATES.filter((def) =>
      (def.group !== 'PO List' || getSetting(sql, 'shopkit.poList')) &&
      ((def.group !== 'Poin' && def.key !== 'staff_redemption_new') || (pointsOn && !(saldoOnly && REDEMPTION_TEMPLATE_KEYS.has(def.key)))) &&
      (def.group !== 'Saldo' || getSetting(sql, 'shopkit.balance')) &&
      ((def.group !== 'Afiliasi' && def.key !== 'staff_affiliate_application') || affiliateOn),
    ).map((def) => view(def, rows.get(def.key))),
    mailEnabled: mailEnabled(sql),
    staffEmails: staffEmails(sql),
  }
}

function template(sql: SqlStorage, key: EmailKey): EmailTemplateView {
  return view(emailDefinition(key)!, sql.exec<Row>('SELECT key, subject, body, enabled FROM shopkit_email_templates WHERE key = ?', key).toArray()[0])
}

/** Whether the store sends all of these emails now: mail works and staff left their templates on. A page may promise them only then. */
export const sendsEmail = (sql: SqlStorage, ...keys: EmailKey[]) => mailEnabled(sql) && keys.every((key) => template(sql, key).enabled)

/** Null for an unknown template. */
export function saveEmailTemplate(sql: SqlStorage, key: string, input: EmailTemplateInput): EmailTemplateView | null {
  const def = emailDefinition(key)
  if (!def) return null
  sql.exec(`INSERT INTO shopkit_email_templates (key, subject, body, enabled, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET subject = excluded.subject, body = excluded.body, enabled = excluded.enabled, updated_at = excluded.updated_at`,
  key, input.subject, input.body, input.enabled || def.required ? 1 : 0, Date.now())
  return template(sql, def.key)
}

/** Kembalikan ke bawaan. Null for an unknown template. */
export function resetEmailTemplate(sql: SqlStorage, key: string): EmailTemplateView | null {
  const def = emailDefinition(key)
  if (!def) return null
  sql.exec('DELETE FROM shopkit_email_templates WHERE key = ?', key)
  return template(sql, def.key)
}

function staffEmails(sql: SqlStorage): string[] {
  return sql.exec<{ email: string }>("SELECT DISTINCT lower(profile_email) AS email FROM users WHERE active = 1 AND profile_email <> '' ORDER BY id").toArray().map((r) => r.email)
}

const staffName = (sql: SqlStorage, actorId: number | null) => actorId === null ? ''
  : sql.exec<{ name: string }>("SELECT CASE WHEN display_name <> '' THEN display_name ELSE username END AS name FROM users WHERE id = ?", actorId).toArray()[0]?.name ?? ''

const storeName = (sql: SqlStorage) => general(sql).storeName || 'Toko'

const LEGACY_EXPIRING_PHRASE = /Tukarkan (?:paling lambat|sebelum) tanggal itu di:/g

function send(sql: SqlStorage, tpl: EmailTemplateView, to: string[], vars: TemplateVariables, ref: string, subjectPrefix = '', order?: AdminOrder) {
  const recipients = to.filter(isAddress)
  if (!recipients.length) return
  let body = tpl.body
  if (tpl.key === 'points_expiring') {
    const note = vars.redeem_note?.trim() ?? ''
    body = body.replace(LEGACY_EXPIRING_PHRASE, note ? `${note} Lihat di:` : 'Lihat poinmu di:')
    if (!note) body = body.replace(/^[ \t]*\{\{\s*redeem_note\s*\}\}[ \t]*\n?/gm, '')
  }
  const subject = (subjectPrefix + (order ? renderOrderTemplate(tpl.subject, vars, order, tpl.key, { isSubject: true }) : renderTemplate(tpl.subject, vars)).replace(/\s+/g, ' ').trim()).slice(0, 300)
  const text = order ? renderOrderTemplate(body, vars, order, tpl.key) : renderTemplate(body, vars)
  for (const address of recipients) enqueueMail(sql, { to: address, subject, text, ref })
}

function orderVars(sql: SqlStorage, order: AdminOrder, notify: Notify): TemplateVariables {
  return { ...orderVariables(order, { origin: notify.origin, timeZone: getSetting(sql, 'shopkit.timezone') as string, staffName: staffName(sql, notify.actorId), reviews: reviewsOn(sql) }), store_name: storeName(sql) }
}

const validAddress = (email: string) => isAddress(email)

/** Queues an order template's email to its buyer or to staff. Returns whether anything was queued. */
export function queueOrderMail(sql: SqlStorage, key: EmailKey, number: string, notify: Notify | null, extra: TemplateVariables = {}): boolean {
  if (!notify?.email || !mailEnabled(sql)) return false
  const tpl = template(sql, key)
  if (!tpl.enabled) return false
  const order = getAdminOrder(sql, number)
  if (!order) return false
  const to = tpl.to === 'staff' ? staffEmails(sql) : [order.buyer.email].filter(validAddress)
  if (!to.length) return false
  send(sql, tpl, to, { ...orderVars(sql, order, notify), ...extra }, `shopkit:order:${number}:${key}`, '', order)
  return true
}

/** Queues a customer template's email (Selamat Sudah Mendaftar, Reset Password, reseller signup) to the customer or to staff. */
export function queueCustomerMail(sql: SqlStorage, key: EmailKey, customerId: number, origin: string, extra: TemplateVariables = {}): boolean {
  if (!mailEnabled(sql)) return false
  const tpl = template(sql, key)
  if (!tpl.enabled) return false
  const c = sql.exec<{ first_name: string; last_name: string; email: string }>('SELECT first_name, last_name, email FROM shopkit_customers WHERE id = ?', customerId).toArray()[0]
  if (!c) return false
  const to = tpl.to === 'staff' ? staffEmails(sql) : [c.email].filter(validAddress)
  if (!to.length) return false
  const vars = { customer_name: `${c.first_name} ${c.last_name}`.trim(), customer_email: c.email, account_link: `${origin}/akun`, store_name: storeName(sql), ...extra }
  send(sql, tpl, to, vars, `shopkit:customer:${key}:${customerId}`)
  return true
}

/** Queues a points/reward template email (never includes bank numbers or shipping addresses). */
export function queuePointsMail(sql: SqlStorage, key: EmailKey, customerId: number, origin: string, extra: TemplateVariables = {}): boolean {
  return queueCustomerMail(sql, key, customerId, origin, extra)
}

/** Queues a balance template email when enabled. */
export function queueBalanceMail(sql: SqlStorage, key: EmailKey, customerId: number, origin: string, extra: TemplateVariables = {}): boolean {
  return queueCustomerMail(sql, key, customerId, origin, extra)
}

/** A template that is not about an order or a customer (Checkout Tertinggal), rendered; null when turned off. */
export function renderOrderlessTemplate(sql: SqlStorage, key: EmailKey, vars: TemplateVariables): { subject: string; text: string } | null {
  const tpl = template(sql, key)
  if (!tpl.enabled) return null
  const all = { store_name: storeName(sql), ...vars }
  return { subject: renderTemplate(tpl.subject, all).replace(/\s+/g, ' ').trim().slice(0, 300), text: renderTemplate(tpl.body, all) }
}

/** A made-up order for a test email from a store with no orders yet. */
function sampleOrder(): AdminOrder {
  const now = Date.now()
  return {
    po: null,
    number: 'CONTOH-0001', invoiceUrl: '/invoice/CONTOH-0001?s=contoh', createdAt: now, expiresAt: null, paidAt: null,
    paymentStatus: 'unpaid', shippingStatus: 'unshipped', stockStatus: 'reduced', paymentMethod: 'transfer',
    buyer: { name: 'Budi Santoso', email: 'budi@example.com', phone: '0812 3456 7890', newsletter: false }, customer: null, dropshipper: null,
    address: { district: '', line: 'Jl. Mawar 1', region: 'Coblong, Kota Bandung, Jawa Barat', postalCode: '40132' },
    shipping: { name: 'JNE REG', estimate: '2–3 hari', cost: 12_000, grams: 500, pickup: false }, note: '', staffNote: '', refundReason: null, refund: null,
    items: [{ bundle: null, position: 0, shipped: 0, productCode: null, name: 'Kaos Polos', variant: 'M, Hitam', sku: '', image: null, qty: 2, price: 85_000, compareAt: null, cost: null, grams: 500, subtotal: 170_000, preorder: null, po: false, refund: null }],
    subtotal: 170_000, discount: 0, discounts: [], uniqueCode: 123, total: 182_123, profit: { total: 0, missingCost: 1 },
    payments: [], shipments: [{ id: 0, courier: 'JNE REG', resi: 'CONTOH123', track: trackingLink('JNE REG', 'CONTOH123', []), items: [], actor: null, at: now }], return: null, events: [], labels: [], digital: null, preorder: null,
    printed: { invoice: false, slip: false, thermal: false },
  }
}

/**
 * Kirim test email: the template filled from the newest order (or made-up values when there is none) to `to`, with
 * "[Tes]" before the subject. Sent even while the template is turned off.
 */
export function sendTestEmail(sql: SqlStorage, key: string, to: unknown, notify: Notify): { ok: true } | FieldErrors | { error: string; status: 404 | 503 } {
  const def = emailDefinition(key)
  if (!def) return { error: 'Template tidak ditemukan.', status: 404 }
  if (typeof to !== 'string' || !validAddress(to.trim()) || to.length > 254) return { errors: { to: 'Isi alamat email yang benar.' } }
  if (!mailEnabled(sql)) return { error: 'Email belum aktif. Atur SMTP di Integrasi & Sistem dulu.', status: 503 }
  const tpl = template(sql, def.key)
  const latest = sql.exec<{ number: string }>('SELECT number FROM shopkit_orders ORDER BY id DESC LIMIT 1').toArray()[0]
  const order = latest ? getAdminOrder(sql, latest.number) : null
  const sample: TemplateVariables = {
    customer_name: 'Budi Santoso', customer_email: 'budi@example.com', account_link: `${notify.origin}/akun`,
    reset_password_link: `${notify.origin}/akun/reset?token=contoh`, store_name: storeName(sql),
    products: '2 × Kaos Polos (M, Hitam)', products_total: 'Rp170.000', recover_link: `${notify.origin}/checkout/pulihkan/contoh`,
    po_name: 'Cetakan ke-3', po_link: `${notify.origin}/akun/po`, po_items: '30 x Buku A\n20 x Buku B', po_total: '50', po_left: '20', po_left_items: '20 x Buku B', pay_until: '31 Des 2026', ready_on: '5 Jan 2027',
    cancelled_products: 'Buku B', cancel_reason: 'Mesin cetak rusak',
    points_amount: '10', usable_until: '31 Jan 2027', redeem_note: 'Tukarkan paling lambat 31 Jan 2027.', points_link: `${notify.origin}/akun/poin`,
    balance_amount: 'Rp50.000', balance_after: 'Rp120.000', balance_valid_until: '31 Jan 2027', balance_reason: 'Hadiah promo', balance_link: `${notify.origin}/akun/saldo`,
    affiliate_code: 'MITRA2027', affiliate_link: `${notify.origin}/akun/afiliasi`, reject_reason: 'Data belum lengkap', signup_link: `${notify.origin}/daftar-afiliasi`, application_link: `${notify.origin}/admin/affiliate/list`,
    payout_months: 'Des 2026', payout_date: '1 Jan 2027', payout_amount_lines: 'Komisi: Rp100.000\nPotongan pajak: Rp10.000\nDitransfer: Rp90.000', payout_target: 'BCA ••••7890',
  }
  const vars = def.vars === 'order' ? orderVars(sql, order ?? sampleOrder(), notify) : sample
  send(sql, tpl, [to.trim().toLowerCase()], { ...sample, ...vars }, `shopkit:test:${key}`, '[Tes] ')
  return { ok: true }
}

type LogRow = Record<string, SqlStorageValue> & {
  id: number; to_address: string; subject: string; status: EmailLogRow['status']; ref: string | null; attempts: number; created_at: number; sent_at: number | null
}
const LOG: ListSpec = {
  search: "(to_address || ' ' || subject)", sort: { created_at: 'id' }, defaultSort: '-created_at',
  facets: { status: { column: "CASE WHEN status = 'sending' THEN 'pending' ELSE status END", values: { pending: 'pending', sent: 'sent', failed: 'failed' } } },
}

function logRow(r: LogRow): EmailLogRow {
  // shopkit:order:<number>:<key>, shopkit:customer:<key>:<id>, shopkit:cart:<key>:<id>, shopkit:test:<key>
  const [app, scope, a, b] = (r.ref ?? '').split(':')
  const key = app !== 'shopkit' ? null : scope === 'order' ? b : scope === 'customer' || scope === 'cart' || scope === 'test' ? a : null
  const def = key ? emailDefinition(key) : null
  const kind: EmailLogRow['kind'] = scope === 'test' && app === 'shopkit' ? 'test' : def ? def.to === 'staff' ? 'staff' : 'buyer' : 'other'
  return {
    id: r.id, to: r.to_address, subject: r.subject, status: r.status, kind, template: def?.label ?? null,
    order: app === 'shopkit' && scope === 'order' ? a ?? null : null, attempts: r.attempts, createdAt: r.created_at, sentAt: r.sent_at,
  }
}

/** The outbox keeps sent and failed mail for 30 days (`mail` plugin). */
export function listEmailLog(sql: SqlStorage, search: string): ListPage<EmailLogRow> {
  const page = listPage<LogRow>(sql, 'mail_outbox', 'id, to_address, subject, status, ref, attempts, created_at, sent_at', LOG, parseListQuery(new URLSearchParams(search), LOG))
  return { total: page.total, items: page.items.map(logRow) }
}

export function getEmailLog(sql: SqlStorage, id: number): EmailLogDetail | null {
  const r = sql.exec<LogRow & { text_body: string; last_error: string | null }>(
    'SELECT id, to_address, subject, status, ref, attempts, created_at, sent_at, text_body, last_error FROM mail_outbox WHERE id = ?', id).toArray()[0]
  return r ? { ...logRow(r), text: r.text_body, lastError: r.last_error } : null
}

/** A template that asks for a review is left out while the store takes none: its link would be empty. */
export function listWhatsappTemplates(sql: SqlStorage): WhatsappTemplate[] {
  const templates = sql.exec<WhatsappTemplate>('SELECT id, name, body FROM shopkit_whatsapp_templates ORDER BY position, id').toArray()
  return reviewsOn(sql) ? templates : templates.filter((t) => !/\{\{\s*review_link\s*\}\}/.test(t.body))
}

/** Adds (`id` null) or saves a template. Null for an unknown id. */
export function saveWhatsappTemplate(sql: SqlStorage, input: WhatsappTemplateInput, id: number | null): WhatsappTemplate | FieldErrors | null {
  const now = Date.now()
  if (id !== null) {
    return sql.exec<WhatsappTemplate>('UPDATE shopkit_whatsapp_templates SET name = ?, body = ?, updated_at = ? WHERE id = ? RETURNING id, name, body', input.name, input.body, now, id).toArray()[0] ?? null
  }
  const { n, last } = sql.exec<{ n: number; last: number | null }>('SELECT count(*) AS n, max(position) AS last FROM shopkit_whatsapp_templates').one()
  if (n >= WHATSAPP_LIMITS.templates) return { errors: { name: `Maksimal ${WHATSAPP_LIMITS.templates} template.` } }
  return sql.exec<WhatsappTemplate>(`INSERT INTO shopkit_whatsapp_templates (name, body, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    RETURNING id, name, body`, input.name, input.body, (last ?? -1) + 1, now, now).one()
}

export function deleteWhatsappTemplate(sql: SqlStorage, id: number): { ok: true } | null {
  return sql.exec('DELETE FROM shopkit_whatsapp_templates WHERE id = ? RETURNING id', id).toArray().length ? { ok: true } : null
}

/** Every template filled for this order, for the WhatsApp dialog on the order detail. Null for an unknown order. */
export function orderWhatsapp(sql: SqlStorage, number: string, notify: Notify): OrderWhatsapp | null {
  const order = getAdminOrder(sql, number)
  if (!order) return null
  const vars = orderVars(sql, order, notify)
  return {
    buyer: { name: order.buyer.name, phone: order.buyer.phone }, dropshipper: order.dropshipper,
    messages: listWhatsappTemplates(sql).map((t) => ({ id: t.id, name: t.name, text: renderOrderTemplate(t.body, vars, order) })),
  }
}
