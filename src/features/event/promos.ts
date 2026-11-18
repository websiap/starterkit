// Kode promo (SPEC: "Kode promo"): codes that discount tickets or unlock ones shown only with a code. Runs inside the
// Durable Object; a code's uses are counted and checked in the same write that places the order.
import { normalizePromo, parseLocal, type PromoCode, type PromoInput, type PublicPromo } from './contract'
import { HOLDS } from './holds'
import { toUtc, type Timezone } from './recurrence'

type Row = { id: number; event_id: number; code: string; discount_type: PromoCode['discount_type']; discount_scope: PromoCode['discount_scope']; amount: number
  ticket_type_ids: string | null; max_uses: number | null; expires_at: string | null }

/** Orders that use a code: all but cancelled and expired ones (`?` = now). */
const USES = `(SELECT count(*) FROM event_orders o WHERE o.promo_code_id = p.id AND (${HOLDS} OR o.status = 'needs_refund'))`

const promoOf = (row: Row & { uses: number; discount_total?: number }): PromoCode => ({
  id: row.id, code: row.code, discount_type: row.discount_type, discount_scope: row.discount_scope, amount: row.amount,
  ticket_type_ids: row.ticket_type_ids ? JSON.parse(row.ticket_type_ids) as number[] : null, max_uses: row.max_uses, expires_at: row.expires_at,
  uses: row.uses, discount_total: row.discount_total ?? 0,
})

/** A code of the event that may be used now, or why not. */
export function usablePromo(sql: SqlStorage, eventId: number, code: string, now: string): PromoCode | string {
  const normalized = normalizePromo(code)
  const row = normalized && sql.exec<Row & { uses: number }>(`SELECT p.*, ${USES} AS uses FROM event_promo_codes p WHERE p.event_id = ? AND p.code = ?`, now, eventId, normalized).toArray()[0]
  if (!row) return 'Kode promo tidak ditemukan.'
  if (row.expires_at && row.expires_at <= now) return 'Kode promo sudah kedaluwarsa.'
  if (row.max_uses !== null && row.uses >= row.max_uses) return 'Kode promo sudah habis dipakai.'
  return promoOf(row)
}

/** What the event page shows about a code the buyer typed. */
export function publicPromo(sql: SqlStorage, slug: string, code: string, now = new Date().toISOString()): PublicPromo | string | null {
  const event = sql.exec<{ id: number }>(`SELECT id FROM events WHERE slug = ? AND status = 'live'`, slug).toArray()[0]
  if (!event) return null
  const promo = usablePromo(sql, event.id, code, now)
  if (typeof promo === 'string') return promo
  const { code: c, discount_type, discount_scope, amount, ticket_type_ids } = promo
  return { code: c, discount_type, discount_scope, amount, ticket_type_ids }
}

/** The event's codes with how often each was used and the discount given. Null when the event does not exist. */
export function listPromos(sql: SqlStorage, eventId: number, now = new Date().toISOString()): PromoCode[] | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  return sql.exec<Row & { uses: number; discount_total: number }>(`SELECT p.*, ${USES} AS uses,
      (SELECT COALESCE(SUM(o.discount), 0) FROM event_orders o WHERE o.promo_code_id = p.id AND (o.paid_at IS NOT NULL OR o.completed_at IS NOT NULL)) AS discount_total
    FROM event_promo_codes p WHERE p.event_id = ? ORDER BY p.created_at DESC, p.id DESC`, now, eventId).toArray().map(promoOf)
}

/** Creates or updates a code. Codes are unique per event; tickets must be the event's. */
export function savePromo(sql: SqlStorage, eventId: number, input: PromoInput, promoId?: number): true | string | null {
  const event = sql.exec<{ timezone: Timezone }>('SELECT timezone FROM events WHERE id = ?', eventId).toArray()[0]
  if (!event) return null
  if (input.ticket_type_ids) {
    const owned = sql.exec(`SELECT id FROM event_ticket_types WHERE event_id = ? AND id IN (${input.ticket_type_ids.map(() => '?').join(', ')})`, eventId, ...input.ticket_type_ids).toArray()
    if (owned.length !== input.ticket_type_ids.length) return 'Ada tiket yang tidak ditemukan.'
  }
  if (sql.exec('SELECT 1 FROM event_promo_codes WHERE event_id = ? AND code = ? AND id != ?', eventId, input.code, promoId ?? 0).toArray().length) return `Kode ${input.code} sudah ada.`
  const local = input.expires_at ? parseLocal(input.expires_at) : null
  const values = [input.code, input.discount_type, input.discount_scope, input.amount, input.ticket_type_ids ? JSON.stringify(input.ticket_type_ids) : null, input.max_uses,
    local ? toUtc(local.day, local.time, event.timezone) : null]
  if (promoId === undefined) {
    sql.exec('INSERT INTO event_promo_codes (event_id, code, discount_type, discount_scope, amount, ticket_type_ids, max_uses, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', eventId, ...values)
    return true
  }
  return sql.exec(`UPDATE event_promo_codes SET code = ?, discount_type = ?, discount_scope = ?, amount = ?, ticket_type_ids = ?, max_uses = ?, expires_at = ?,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND event_id = ? RETURNING id`, ...values, promoId, eventId).toArray().length ? true : null
}

/** Deletes a code no order used; a used one should expire instead, so its orders keep pointing to it. */
export function deletePromo(sql: SqlStorage, eventId: number, promoId: number): true | string | null {
  const row = sql.exec<{ id: number }>('SELECT id FROM event_promo_codes WHERE id = ? AND event_id = ?', promoId, eventId).toArray()[0]
  if (!row) return null
  if (sql.exec('SELECT 1 FROM event_orders WHERE promo_code_id = ? LIMIT 1', promoId).toArray().length) return 'Kode ini sudah dipakai. Atur waktu kedaluwarsa agar tidak bisa dipakai lagi.'
  sql.exec('DELETE FROM event_promo_codes WHERE id = ?', promoId)
  return true
}
