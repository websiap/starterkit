// PO List in storage (Durable Object only): the staff list, the period form, publishing, and cancelling. Every call
// answers 404 while the feature is off; its data stays.
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { FieldErrors } from './contract'
import { poCancellable, poEditable, poItemCancellable, poLocked, poMissing, poPhase, poRunning, type PoAction, type PoInput, type PoItem, type PoPeriod, type PoStatus, type PoSummary, type PoVisibility } from './po'
import type { Notify } from './notifications'
import { cancelInPayment, waitingOrders } from './po-follow'
import { settleClosedPo } from './po-list'
import { mailPartners, planReminders, poOwing } from './po-mail'
import { storePoResults } from './po-results'
import { dayIn } from './report'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
/** `orders`: the orders that stand in the way, by number. */
export type PoFailure = { status: 404 | 409; error: string; orders?: string[] }
export const OFF: PoFailure = { status: 404, error: 'Fitur PO List sedang mati.' }
export const MISSING: PoFailure = { status: 404, error: 'Periode PO tidak ditemukan.' }

export const poListOn = (sql: SqlStorage) => getSetting(sql, 'shopkit.poList') === true

export type PoRow = {
  id: number; code: string; name: string; status: PoStatus; visibility: PoVisibility; group_ids: string; opens_at: number | null; closes_at: number | null
  pay_from: string | null; pay_until: string | null; ready_on: string | null; reduce_percent: number; grace_days: number; cancel_reason: string
  published_at: number | null; created_at: number; updated_at: number; settled_at: number | null; finished_at: number | null
}
type Row = PoRow
export const timed = (r: Pick<Row, 'status' | 'opens_at' | 'closes_at'>) => ({ status: r.status, opensAt: r.opens_at, closesAt: r.closes_at })
export const rowOf = (sql: SqlStorage, code: string) => sql.exec<Row>('SELECT * FROM shopkit_po_periods WHERE code = ?', code).toArray()[0]

export function periodOf(sql: SqlStorage, r: Row): PoPeriod {
  const items = sql.exec<{ productId: number; quota: number | null; maxPerPartner: number | null; code: string; name: string; image: string | null; cancelReason: string | null }>(
    `SELECT i.product_id AS productId, i.quota, i.max_per_partner AS maxPerPartner, p.code, p.name, CASE WHEN i.cancelled_at IS NOT NULL THEN i.cancel_reason END AS cancelReason,
      (SELECT key FROM shopkit_product_images m WHERE m.product_id = p.id ORDER BY position LIMIT 1) AS image
      FROM shopkit_po_items i JOIN shopkit_products p ON p.id = i.product_id WHERE i.period_id = ? ORDER BY i.position`, r.id).toArray() satisfies PoItem[]
  return {
    code: r.code, name: r.name, status: r.status, visibility: r.visibility, groupIds: JSON.parse(r.group_ids) as number[], opensAt: r.opens_at, closesAt: r.closes_at,
    payFrom: r.pay_from, payUntil: r.pay_until, readyOn: r.ready_on, reducePercent: r.reduce_percent, graceDays: r.grace_days, cancelReason: r.cancel_reason,
    publishedAt: r.published_at, finishedAt: r.finished_at, createdAt: r.created_at, updatedAt: r.updated_at, items,
  }
}

const LIST: ListSpec = { search: 'name', sort: { created_at: 'id', name: 'name COLLATE NOCASE', opens_at: 'opens_at' }, defaultSort: '-created_at', facets: {} }

export function listPo(sql: SqlStorage, search: string): ListPage<PoSummary> | PoFailure {
  if (!poListOn(sql)) return OFF
  const page = listPage<Row & { products: number; filled: number; group_names: string }>(sql, `(SELECT p.*, (SELECT count(*) FROM shopkit_po_items i WHERE i.period_id = p.id) AS products,
    (SELECT coalesce(sum(e.qty), 0) FROM shopkit_po_items i JOIN shopkit_po_entries e ON e.item_id = i.id WHERE i.period_id = p.id) AS filled,
    (SELECT json_group_array(g.name) FROM shopkit_reseller_groups g WHERE g.id IN (SELECT value FROM json_each(p.group_ids))) AS group_names
    FROM shopkit_po_periods p)`, '*', LIST, parseListQuery(new URLSearchParams(search), LIST))
  return { total: page.total, items: page.items.map((r) => ({
    code: r.code, name: r.name, status: r.status, visibility: r.visibility, opensAt: r.opens_at, closesAt: r.closes_at, payUntil: r.pay_until,
    products: r.products, filled: r.filled, groups: JSON.parse(r.group_names) as string[],
  })) }
}

export function getPo(sql: SqlStorage, code: string): PoPeriod | PoFailure {
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  return row ? periodOf(sql, row) : MISSING
}

/** What only the database knows: the groups and products exist, and payment starts after the list closes. */
function storedErrors(sql: SqlStorage, input: PoInput): Record<string, string> {
  const errors: Record<string, string> = {}
  const groups = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_reseller_groups WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(input.groupIds)).one().n
  if (groups !== input.groupIds.length) errors.groupIds = 'Ada grup yang sudah dihapus. Pilih ulang.'
  const products = sql.exec<{ id: number; digital: number; archived_at: number | null }>('SELECT id, digital, archived_at FROM shopkit_products WHERE id IN (SELECT value FROM json_each(?))',
    JSON.stringify(input.items.map((i) => i.productId))).toArray()
  if (products.length !== input.items.length || products.some((p) => p.archived_at !== null)) errors.items = 'Ada produk yang sudah dihapus. Keluarkan dulu dari daftar.'
  else if (products.some((p) => p.digital)) errors.items = 'Produk digital tidak bisa masuk PO List.'
  if (input.closesAt !== null && input.payFrom !== null && input.payFrom < dayIn(input.closesAt, getSetting(sql, 'shopkit.timezone') as string)) {
    errors.payFrom = 'Masa bayar tidak boleh dimulai sebelum pengisian ditutup.'
  }
  return errors
}

/** Quotas and maximums may not go below what partners already put on their lists. */
function filledErrors(sql: SqlStorage, periodId: number, input: PoInput): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const r of sql.exec<{ product_id: number; filled: number; most: number }>(`SELECT product_id, sum(qty) AS filled, max(qty) AS most FROM (
      SELECT i.product_id, sum(e.qty) AS qty FROM shopkit_po_items i JOIN shopkit_po_entries e ON e.item_id = i.id WHERE i.period_id = ? GROUP BY i.product_id, e.member_id)
      GROUP BY product_id`, periodId).toArray()) {
    const item = input.items.find((i) => i.productId === r.product_id)
    if (item?.quota && item.quota < r.filled) errors[`quota:${r.product_id}`] = `Sudah terisi ${r.filled}.`
    if (item?.maxPerPartner && item.maxPerPartner < r.most) errors[`max:${r.product_id}`] = `Ada reseller yang sudah mengisi ${r.most}.`
  }
  return errors
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
function newCode(sql: SqlStorage): string {
  for (;;) {
    const code = 'PO-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!rowOf(sql, code)) return code
  }
}

/** Adds a draft (`code` null) or saves a period. One that partners can see must stay complete and keep its terms. */
export function savePo(storage: Storage, input: PoInput, code: string | null, now = Date.now()): PoPeriod | FieldErrors | PoFailure {
  const { sql } = storage
  if (!poListOn(sql)) return OFF
  return storage.transactionSync(() => {
    const row = code === null ? undefined : rowOf(sql, code)
    if (code !== null && !row) return MISSING
    if (row) {
      const phase = poPhase(timed(row), now)
      if (!poEditable(phase)) return { status: 409 as const, error: 'Periode ini tidak bisa diubah lagi.' }
      if (phase !== 'draft') {
        const errors = { ...poMissing(input), ...poLocked(phase, periodOf(sql, row), input) }
        if (phase !== 'closed' && !errors.closesAt && input.closesAt! <= now) errors.closesAt = 'Waktu tutup sudah lewat.'
        if (phase === 'open') Object.assign(errors, filledErrors(sql, row.id, input))
        if (Object.keys(errors).length) return { errors }
      }
      // A closed list keeps products and groups that were removed from the store since.
      const errors = storedErrors(sql, input)
      if (phase === 'closed') { delete errors.items; delete errors.groupIds }
      if (Object.keys(errors).length) return { errors }
    } else {
      const errors = storedErrors(sql, input)
      if (Object.keys(errors).length) return { errors }
    }
    const values = [input.name, input.visibility, JSON.stringify(input.groupIds), input.opensAt, input.closesAt, input.payFrom, input.payUntil, input.readyOn, input.reducePercent, input.graceDays]
    const id = row
      ? sql.exec<{ id: number }>(`UPDATE shopkit_po_periods SET name = ?, visibility = ?, group_ids = ?, opens_at = ?, closes_at = ?, pay_from = ?, pay_until = ?, ready_on = ?,
          reduce_percent = ?, grace_days = ?, updated_at = ? WHERE id = ? RETURNING id`, ...values, now, row.id).one().id
      : sql.exec<{ id: number }>(`INSERT INTO shopkit_po_periods (name, visibility, group_ids, opens_at, closes_at, pay_from, pay_until, ready_on, reduce_percent, grace_days,
          code, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?) RETURNING id`, ...values, newCode(sql), now, now).one().id
    sql.exec('DELETE FROM shopkit_po_items WHERE period_id = ? AND product_id NOT IN (SELECT value FROM json_each(?))', id, JSON.stringify(input.items.map((i) => i.productId)))
    input.items.forEach((item, position) => sql.exec(`INSERT INTO shopkit_po_items (period_id, product_id, position, quota, max_per_partner) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(period_id, product_id) DO UPDATE SET position = excluded.position, quota = excluded.quota, max_per_partner = excluded.max_per_partner`,
    id, item.productId, position, item.quota, item.maxPerPartner))
    return periodOf(sql, sql.exec<Row>('SELECT * FROM shopkit_po_periods WHERE id = ?', id).one())
  })
}

/**
 * Terbitkan a complete draft, open payment of a closed list (or move its deadline), Batalkan a published period or one
 * product with a reason, or Selesai. Once payment is open, cancelling rejects unpaid orders and waits for refunds.
 */
export function actPo(storage: Storage, actorId: number, code: string, action: PoAction, notify: Notify | null = null, now = Date.now()): PoPeriod | FieldErrors | PoFailure {
  const { sql } = storage
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  const phase = poPhase(timed(row), now)
  // Links in mail the alarm sends later need the store's address.
  if (notify) sql.exec('UPDATE shopkit_po_periods SET origin = ? WHERE id = ?', notify.origin, row.id)
  if (action.action === 'publish') {
    if (phase !== 'draft') return { status: 409, error: 'Periode ini sudah diterbitkan.' }
    const period = periodOf(sql, row)
    const errors = { ...storedErrors(sql, period), ...poMissing(period) }
    if (!errors.closesAt && period.closesAt! <= now) errors.closesAt = 'Waktu tutup sudah lewat.'
    if (Object.keys(errors).length) return { errors }
    sql.exec(`UPDATE shopkit_po_periods SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
  } else if (action.action === 'pay') {
    if (phase !== 'closed' && phase !== 'payment') return { status: 409, error: 'Pembayaran dibuka setelah pengisian ditutup.' }
    const today = dayIn(now, getSetting(sql, 'shopkit.timezone') as string)
    if (action.payUntil < today) return { errors: { payUntil: 'Batas bayar tidak boleh sebelum hari ini.' } }
    if (phase === 'payment') sql.exec('UPDATE shopkit_po_periods SET pay_until = ?, updated_at = ? WHERE id = ?', action.payUntil, now, row.id)
    else {
      settleClosedPo(storage, now) // the alarm may not have run yet
      sql.exec(`UPDATE shopkit_po_periods SET status = 'payment', pay_from = ?, pay_until = ?, updated_at = ? WHERE id = ?`, today, action.payUntil, now, row.id)
      if (notify?.email) mailPartners(sql, row, 'po_payment', (p) => poOwing(p) > 0, {}, now)
    }
    planReminders(sql, { id: row.id, pay_until: action.payUntil }, now)
  } else if (action.action === 'finish') {
    if (phase !== 'payment') return { status: 409, error: 'Hanya periode dalam masa bayar yang bisa diselesaikan.' }
    const orders = waitingOrders(sql, row.id)
    if (orders.length) return { status: 409, error: 'Masih ada order yang menunggu pembayaran. Konfirmasi atau tolak dulu.', orders }
    sql.exec(`UPDATE shopkit_po_periods SET status = 'finished', finished_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
    storePoResults(sql, row)
  } else if (action.action === 'cancel_item') {
    if (!poItemCancellable(phase)) return { status: 409, error: 'Produk bisa dibatalkan setelah pengisian ditutup, sebelum periode selesai.' }
    const items = periodOf(sql, row).items, item = items.find((i) => i.code === action.code)
    if (!item) return { status: 404, error: 'Produk ini tidak ada di periode ini.' }
    if (item.cancelReason !== null) return { status: 409, error: 'Produk ini sudah dibatalkan.' }
    if (items.every((i) => i === item || i.cancelReason !== null)) return { status: 409, error: 'Ini produk terakhir. Batalkan periodenya.' }
    const refused = cancelInPayment(storage, actorId, row.id, item.productId, `Produk PO dibatalkan toko: ${item.name}. ${action.reason}`, () => {
      sql.exec('UPDATE shopkit_po_items SET cancelled_at = ?, cancel_reason = ? WHERE period_id = ? AND product_id = ?', now, action.reason, row.id, item.productId)
      sql.exec('UPDATE shopkit_po_periods SET updated_at = ? WHERE id = ?', now, row.id)
      if (notify?.email) mailPartners(sql, row, 'po_cancelled', (p) => p.entries.some((e) => e.itemCode === item.code && e.qty > 0), { cancel_reason: action.reason, cancelled_products: item.name }, now)
    })
    if (refused) return refused
  } else {
    if (!poCancellable(phase)) return { status: 409, error: phase === 'draft' ? 'Draft cukup dihapus.' : 'Periode ini tidak bisa dibatalkan.' }
    const refused = cancelInPayment(storage, actorId, row.id, null, `PO dibatalkan toko: ${action.reason}`, () => {
      sql.exec(`UPDATE shopkit_po_periods SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?`, action.reason, now, row.id)
      if (notify?.email) mailPartners(sql, row, 'po_cancelled', (p) => p.total > 0, { cancel_reason: action.reason, cancelled_products: 'Seluruh PO' }, now)
    })
    if (refused) return refused
  }
  return periodOf(sql, rowOf(sql, code)!)
}

/** Deletes a draft. A published period is cancelled instead, so its history stays. */
export function deletePo(sql: SqlStorage, code: string): { ok: true } | PoFailure {
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  if (row.status !== 'draft') return { status: 409, error: 'Hanya draft yang bisa dihapus.' }
  sql.exec('DELETE FROM shopkit_po_periods WHERE id = ?', row.id)
  return { ok: true }
}

/** The name of a period that keeps the feature on, or null. */
export function runningPo(sql: SqlStorage, now = Date.now()): string | null {
  return sql.exec<Pick<Row, 'name' | 'status' | 'opens_at' | 'closes_at'>>(`SELECT name, status, opens_at, closes_at FROM shopkit_po_periods WHERE status IN ('published', 'payment')`).toArray()
    .find((r) => poRunning(poPhase(timed(r), now)))?.name ?? null
}
