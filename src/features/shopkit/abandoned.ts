// Checkout Tertinggal (Durable Object only): record, list, remove, the recovery data, and the reminder email.
import { reserveAttemptKeys } from '@/features/auth/server'
import { isAddress } from '@/features/mail/contract'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { getSetting, putSetting } from '@/features/settings/server'
import { ABANDONED_KEEP_DAYS, recoverPath, type AbandonedCheckout, type AbandonedInput, type AbandonedItem } from './abandoned-cart'
import { bundleRule } from './bundles'
import { priceCart, type CartInputLine } from './cart-pricing'
import { ABANDONED_REMINDER } from './contract'
import { customerIdOf } from './customer-auth'
import { rupiah } from './format'
import { renderOrderlessTemplate } from './notifications'
import { productFinder } from './orders'

/** New records per visitor (IP) in the attempts window; updates of one's own record are free. */
export const ABANDONED_LIMIT = 20
const DAY = 86_400_000

type Row = { id: number; token: string; email: string; name: string; phone: string; items: string; subtotal: number; code: string | null; first_name: string | null
  last_name: string | null; created_at: number; updated_at: number; reminded_at: number | null }

const purge = (sql: SqlStorage, now: number) => sql.exec('DELETE FROM shopkit_abandoned_checkouts WHERE updated_at <= ?', now - ABANDONED_KEEP_DAYS * DAY)

/**
 * Records (or updates, by token) a checkout in progress. Answers the token the browser keeps. Nothing worth keeping
 * (every line gone) answers `{ token: null }`.
 */
export function recordAbandoned(sql: SqlStorage, input: AbandonedInput, clientKey: string, customerHash: string | null, origin: string, now = Date.now()):
  { token: string | null } | { limited: string } {
  purge(sql, now)
  const cart = priceCart(productFinder(sql), input.lines, null, (code) => bundleRule(sql, code))
  const kept = cart.lines.filter((l) => l.problem !== 'gone' && l.problem !== 'sold_out')
  const existing = input.token ? sql.exec<{ id: number }>('SELECT id FROM shopkit_abandoned_checkouts WHERE token = ?', input.token).toArray()[0] : undefined
  if (!kept.length) {
    if (existing) sql.exec('DELETE FROM shopkit_abandoned_checkouts WHERE id = ?', existing.id)
    return { token: null }
  }
  const items: AbandonedItem[] = kept.map((l) => ({ name: l.name, variant: l.variant, qty: l.qty }))
  const lines: CartInputLine[] = kept.map((l) => ({ code: l.code, combo: l.combo, qty: l.qty, ...(l.bundle ? { bundle: { code: l.bundle.code, key: l.bundle.key, group: l.bundle.group } } : {}) }))
  const customerId = customerIdOf(sql, customerHash)
  if (existing) {
    // A changed cart or contact earns a new reminder.
    sql.exec(`UPDATE shopkit_abandoned_checkouts SET email = ?, name = ?, phone = ?, lines = ?, items = ?, subtotal = ?, customer_id = coalesce(?, customer_id),
      origin = ?, updated_at = ?, reminded_at = NULL WHERE id = ?`, input.email, input.name, input.phone, JSON.stringify(lines), JSON.stringify(items), cart.subtotal,
    customerId, origin, now, existing.id)
    return { token: input.token! }
  }
  if (reserveAttemptKeys(sql, [[`shopkit-abandoned:${clientKey}`, ABANDONED_LIMIT]])) return { limited: 'Terlalu banyak permintaan. Coba lagi nanti.' }
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  sql.exec(`INSERT INTO shopkit_abandoned_checkouts (token, email, name, phone, lines, items, subtotal, customer_id, origin, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, token, input.email, input.name, input.phone, JSON.stringify(lines), JSON.stringify(items), cart.subtotal, customerId, origin, now, now)
  return { token }
}

/** The buyer ordered: drop the record (by token) and any other of the same email. */
export function clearAbandoned(sql: SqlStorage, token: string | undefined, email: string) {
  sql.exec(`DELETE FROM shopkit_abandoned_checkouts WHERE token = ? OR (? <> '' AND email = lower(?))`, token ?? '', email, email)
}

export function listAbandoned(sql: SqlStorage): AbandonedCheckout[] {
  purge(sql, Date.now())
  return sql.exec<Row>(`SELECT a.id, a.token, a.email, a.name, a.phone, a.items, a.subtotal, c.code, c.first_name, c.last_name, a.created_at, a.updated_at, a.reminded_at
    FROM shopkit_abandoned_checkouts a LEFT JOIN shopkit_customers c ON c.id = a.customer_id ORDER BY a.updated_at DESC LIMIT 500`).toArray().map((r) => ({
    id: r.id, email: r.email, name: r.name, phone: r.phone, items: JSON.parse(r.items) as AbandonedItem[], subtotal: r.subtotal,
    customer: r.code ? { code: r.code, name: `${r.first_name} ${r.last_name}`.trim() } : null,
    createdAt: r.created_at, updatedAt: r.updated_at, remindedAt: r.reminded_at, recoverUrl: recoverPath(r.token),
  }))
}

export function deleteAbandoned(sql: SqlStorage, id: number): { ok: true } | null {
  return sql.exec('DELETE FROM shopkit_abandoned_checkouts WHERE id = ? RETURNING id', id).toArray().length ? { ok: true } : null
}

/** What the recovery page puts back in the browser. */
export function abandonedCart(sql: SqlStorage, token: string): { lines: CartInputLine[]; email: string; name: string; phone: string } | null {
  const row = sql.exec<{ lines: string; email: string; name: string; phone: string }>('SELECT lines, email, name, phone FROM shopkit_abandoned_checkouts WHERE token = ?', token).toArray()[0]
  return row ? { lines: JSON.parse(row.lines) as CartInputLine[], email: row.email, name: row.name, phone: row.phone } : null
}

/** Email Checkout Tertinggal: after how long, or 'never'. Null for a value not offered. */
export function setAbandonedReminder(sql: SqlStorage, value: string): { ok: true } | null {
  if (!ABANDONED_REMINDER.some((o) => o.value === value)) return null
  putSetting(sql, 'shopkit.abandonedReminder', value, null)
  return { ok: true }
}

export const abandonedReminder = (sql: SqlStorage) => getSetting(sql, 'shopkit.abandonedReminder') as string

const delay = (sql: SqlStorage) => { const v = getSetting(sql, 'shopkit.abandonedReminder') as string; return v === 'never' ? null : Number(v) * 60_000 }

/** When the next reminder or removal is due (ms), or null. */
export function abandonedDue(sql: SqlStorage): number | null {
  const wait = delay(sql)
  const gone = sql.exec<{ at: number | null }>('SELECT min(updated_at) + ? AS at FROM shopkit_abandoned_checkouts', ABANDONED_KEEP_DAYS * DAY).one().at
  if (gone === null || wait === null) return gone
  const remind = sql.exec<{ at: number | null }>(`SELECT min(updated_at + ?) AS at FROM shopkit_abandoned_checkouts WHERE reminded_at IS NULL AND email <> ''`, wait).one().at
  return remind === null ? gone : Math.min(gone, remind)
}

/** Removes old records, then sends the Checkout Tertinggal emails due by `now` (inside the caller's transaction). Each record is reminded once. */
export function sendAbandonedReminders(sql: SqlStorage, now: number) {
  purge(sql, now) // checkout promises the buyer 30 days, also in a store nobody visits
  const wait = delay(sql)
  if (wait === null) return
  const due = sql.exec<{ id: number; token: string; email: string; name: string; items: string; subtotal: number; origin: string }>(`SELECT id, token, email, name, items, subtotal, origin
    FROM shopkit_abandoned_checkouts WHERE reminded_at IS NULL AND email <> '' AND updated_at + ? <= ?`, wait, now).toArray()
  for (const r of due) {
    sql.exec('UPDATE shopkit_abandoned_checkouts SET reminded_at = ? WHERE id = ?', now, r.id)
    if (!mailEnabled(sql)) continue
    const items = JSON.parse(r.items) as AbandonedItem[]
    const mail = renderOrderlessTemplate(sql, 'cart_abandoned', {
      customer_name: r.name || 'Kak', customer_email: r.email, recover_link: `${r.origin}${recoverPath(r.token)}`,
      products: items.map((i) => `${i.qty} × ${i.name}${i.variant ? ` (${i.variant})` : ''}`).join('\n'), products_total: rupiah(r.subtotal),
    })
    if (mail && isAddress(r.email)) enqueueMail(sql, { to: r.email, subject: mail.subject, text: mail.text, ref: `shopkit:cart:cart_abandoned:${r.id}` })
  }
}
