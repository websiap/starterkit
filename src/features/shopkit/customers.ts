// Pelanggan (Durable Object only): the staff list, detail, form, and delete, and the Tamu customer a guest checkout
// makes or finds by email.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { FieldErrors } from './contract'
import type { CustomerDeleteInfo } from './points-contract'
import { getSetting, putSetting } from '@/features/settings/server'
import { anonymizeCustomerAffiliate } from './affiliates'
import { affiliateDeleteBlockReason } from './commissions'
import { balanceDeleteBlockReason, expireCustomerBalanceIfNeeded } from './balance'
import { customerPointsLost, parsePointsFor } from './points'
import { validEmail, type Customer, type CustomerAddress, type CustomerAddressInput, type CustomerEvent, type CustomerInput, type ResellerGroup, type ResellerGroupInput, type CustomerOrder, type CustomerSummary, type CustomerType } from './customer'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
/** Orders whose money counts in Total Belanja. */
const SPENT = `('paid', 'refund_requested', 'refund_rejected')`

function newCode(sql: SqlStorage): string {
  for (;;) {
    const code = 'C-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!sql.exec('SELECT 1 FROM shopkit_customers WHERE code = ?', code).toArray().length) return code
  }
}

const CUSTOMER_LIST: ListSpec = {
  search: 'haystack',
  sort: { created_at: 'id', name: 'name COLLATE NOCASE', total_spent: 'total_spent', order_count: 'order_count' },
  defaultSort: '-created_at',
  facets: { type: { column: 'type', values: { login: 'login', guest: 'guest', manual: 'manual' } } },
}
const CUSTOMER_ROWS = `(SELECT c.id, c.code, trim(c.first_name || ' ' || c.last_name) AS name, c.email, c.phone, c.type, c.created_at,
  (SELECT count(*) FROM shopkit_orders o WHERE o.customer_id = c.id) AS order_count,
  (SELECT coalesce(sum(total), 0) FROM shopkit_orders o WHERE o.customer_id = c.id AND o.payment_status IN ${SPENT}) AS total_spent,
  c.first_name || ' ' || c.last_name || ' ' || c.email || ' ' || c.phone || ' ' || c.code || ' ' || c.tags AS haystack
  FROM shopkit_customers c)`

/** Daftar Pelanggan: tabs by type (`type=`), search over name, email, phone, code, and tags. */
export function listCustomers(sql: SqlStorage, search: string): ListPage<CustomerSummary> {
  const page = listPage<CustomerSummary & { haystack?: string }>(sql, CUSTOMER_ROWS, '*', CUSTOMER_LIST, parseListQuery(new URLSearchParams(search), CUSTOMER_LIST))
  return { total: page.total, items: page.items.map(({ haystack: _, ...row }) => row) }
}

type Row = { id: number; code: string; first_name: string; last_name: string; email: string; phone: string; newsletter: number; type: CustomerType; tags: string; notes: string; created_at: number }

export function getCustomer(sql: SqlStorage, code: string): Customer | null {
  const row = sql.exec<Row & { reseller_group_id: number | null }>('SELECT * FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  if (!row) return null
  const addresses = sql.exec<CustomerAddress>(`SELECT a.id, a.name, a.phone, a.district, coalesce(r.label, '') AS region, a.address, a.postal_code AS postalCode
    FROM shopkit_customer_addresses a LEFT JOIN shopkit_regions r ON r.code = a.district WHERE a.customer_id = ? ORDER BY a.position, a.id`, row.id).toArray()
  const orders = sql.exec<CustomerOrder>(`SELECT number, total, payment_status, shipping_status, created_at FROM shopkit_orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`, row.id).toArray()
  const totals = sql.exec<{ count: number; spent: number }>(`SELECT count(*) AS count, coalesce(sum(CASE WHEN payment_status IN ${SPENT} THEN total END), 0) AS spent
    FROM shopkit_orders WHERE customer_id = ?`, row.id).one()
  const events = sql.exec<CustomerEvent>(`SELECT e.type, e.detail, u.username AS actor, e.at FROM shopkit_customer_events e LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.customer_id = ? ORDER BY e.at DESC, e.id DESC LIMIT 50`, row.id).toArray()
  const resellerGroup = row.reseller_group_id === null ? null
    : sql.exec<{ id: number; name: string }>('SELECT id, name FROM shopkit_reseller_groups WHERE id = ?', row.reseller_group_id).toArray()[0] ?? null
  return {
    events, resellerGroup,
    code: row.code, firstName: row.first_name, lastName: row.last_name, email: row.email, phone: row.phone, newsletter: !!row.newsletter, type: row.type,
    tags: JSON.parse(row.tags) as string[], notes: row.notes, addresses, createdAt: row.created_at, orderCount: totals.count, totalSpent: totals.spent, orders,
  }
}

const emailTaken = (sql: SqlStorage, email: string, exceptId: number | null) =>
  !!email && sql.exec('SELECT 1 FROM shopkit_customers WHERE email = ? AND id IS NOT ?', email, exceptId).toArray().length > 0

/** Adds (`code` null) or saves a customer with its addresses. Null for an unknown code. */
export function saveCustomer(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, input: CustomerInput, code: string | null): Customer | FieldErrors | null {
  const { sql } = storage
  return storage.transactionSync((): Customer | FieldErrors | null => {
    const row = code ? sql.exec<{ id: number; type: CustomerType; password_hash: string | null; email: string }>('SELECT id, type, password_hash, email FROM shopkit_customers WHERE code = ?', code).toArray()[0] : undefined
    if (code && !row) return null
    if (input.email && input.email !== row?.email && !validEmail(input.email)) return { errors: { email: 'Isi email yang benar.' } }
    if (emailTaken(sql, input.email, row?.id ?? null)) return { errors: { email: 'Email ini sudah dipakai pelanggan lain.' } }
    if (input.resellerGroupId !== null && !sql.exec('SELECT 1 FROM shopkit_reseller_groups WHERE id = ?', input.resellerGroupId).toArray().length)
      return { errors: { resellerGroupId: 'Grup reseller tidak ditemukan.' } }
    if (unknownDistrict(sql, input.addresses)) return { errors: { addresses: 'Pilih kecamatan setiap alamat.' } }
    // Bisa Login needs a password; a customer with one stays Bisa Login.
    const type: CustomerType = row?.password_hash ? 'login' : input.type === 'login' ? 'manual' : input.type
    if (type === 'login' && !input.email) return { errors: { email: 'Pelanggan yang bisa login perlu email.' } }
    const now = Date.now()
    let id = row?.id
    if (id) {
      sql.exec(`UPDATE shopkit_customers SET first_name = ?, last_name = ?, email = ?, phone = ?, newsletter = ?, type = ?, tags = ?, notes = ?, reseller_group_id = ?, updated_at = ? WHERE id = ?`,
        input.firstName, input.lastName, input.email, input.phone, input.newsletter ? 1 : 0, type, JSON.stringify(input.tags), input.notes, input.resellerGroupId, now, id)
    } else {
      id = sql.exec<{ id: number }>(`INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, newsletter, type, tags, notes, reseller_group_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, newCode(sql), input.firstName, input.lastName, input.email, input.phone, input.newsletter ? 1 : 0, type,
        JSON.stringify(input.tags), input.notes, input.resellerGroupId, now, now).one().id
    }
    saveAddresses(sql, id, input.addresses)
    return getCustomer(sql, sql.exec<{ code: string }>('SELECT code FROM shopkit_customers WHERE id = ?', id).one().code)!
  })
}

/** Replaces a customer's addresses: rows with a known id are updated, others added, missing ones deleted. */
export function saveAddresses(sql: SqlStorage, customerId: number, addresses: CustomerAddressInput[]) {
  const keep = addresses.map((a) => a.id).filter((a): a is number => a !== null)
  sql.exec('DELETE FROM shopkit_customer_addresses WHERE customer_id = ? AND id NOT IN (SELECT value FROM json_each(?))', customerId, JSON.stringify(keep))
  addresses.forEach((a, position) => {
    const values = [position, a.name, a.phone, a.district, a.address, a.postalCode] as const
    const updated = a.id !== null && sql.exec('UPDATE shopkit_customer_addresses SET position = ?, name = ?, phone = ?, district = ?, address = ?, postal_code = ? WHERE id = ? AND customer_id = ? RETURNING id',
      ...values, a.id, customerId).toArray().length > 0
    if (!updated) sql.exec('INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, ?, ?, ?, ?, ?, ?)', customerId, ...values)
  })
}

export const unknownDistrict = (sql: SqlStorage, addresses: CustomerAddressInput[]) =>
  addresses.some((a) => !sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ? AND level = 3', a.district).toArray().length)

export const newCustomerCode = newCode

function deleteBlockReason(sql: SqlStorage, code: string): { reason: string | null; waitingRedemptions: number } {
  const customer = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  const running = sql.exec<{ name: string }>(`SELECT p.name FROM shopkit_customers c JOIN shopkit_po_members m ON m.customer_id = c.id JOIN shopkit_po_periods p ON p.id = m.period_id
    WHERE c.code = ? AND p.status IN ('published', 'payment') LIMIT 1`, code).toArray()[0]
  const waitingRedemptions = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM shopkit_customers c JOIN shopkit_redemptions r ON r.customer_id = c.id
    WHERE c.code = ? AND r.status IN ('waiting', 'approved')`, code).one().n
  if (customer) {
    const balanceReason = balanceDeleteBlockReason(sql, customer.id)
    if (balanceReason) return { reason: balanceReason, waitingRedemptions }
    const affiliateReason = affiliateDeleteBlockReason(sql, customer.id)
    if (affiliateReason) return { reason: affiliateReason, waitingRedemptions }
  }
  if (running) return { reason: `Pelanggan ini punya komitmen di periode PO "${running.name}" yang masih berjalan.`, waitingRedemptions }
  const openRedemption = sql.exec<{ code: string }>(`SELECT r.code FROM shopkit_customers c JOIN shopkit_redemptions r ON r.customer_id = c.id
    WHERE c.code = ? AND r.status IN ('waiting', 'approved') LIMIT 1`, code).toArray()[0]
  if (openRedemption) return { reason: `Pelanggan ini masih punya penukaran hadiah (${openRedemption.code}) yang belum selesai. Selesaikan dulu.`, waitingRedemptions }
  return { reason: null, waitingRedemptions: 0 }
}

/** Pre-delete check for a customer: whether deletion is blocked and how many usable points would be lost. */
export function customerDeleteInfo(sql: SqlStorage, code: string, now = Date.now()): CustomerDeleteInfo | null {
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  if (!row) return null
  const { reason, waitingRedemptions } = deleteBlockReason(sql, code)
  return {
    canDelete: reason === null,
    reason,
    waitingRedemptions,
    pointsLost: customerPointsLost(sql, row.id, now),
  }
}

/** Deletes a customer and its addresses; its orders and PO lists stay, without a customer. Refused while one of its lists runs or a redemption waits. */
export function deleteCustomer(sql: SqlStorage, code: string): { ok: true } | { status: 409; error: string } | null {
  const { reason } = deleteBlockReason(sql, code)
  if (reason) return { status: 409, error: reason }
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  if (!row) return null
  // Book Hangus for any expired unswept balance before CASCADE drops the summary row, keeping totals exact.
  expireCustomerBalanceIfNeeded(sql, row.id)
  anonymizeCustomerAffiliate(sql, row.id)
  sql.exec('DELETE FROM shopkit_customers WHERE id = ?', row.id)
  sql.exec('DELETE FROM shopkit_customer_addresses WHERE customer_id = ?', row.id)
  sql.exec('DELETE FROM shopkit_customer_sessions WHERE customer_id = ?', row.id)
  sql.exec('DELETE FROM shopkit_customer_resets WHERE customer_id = ?', row.id)
  sql.exec('DELETE FROM shopkit_customer_events WHERE customer_id = ?', row.id)
  sql.exec('DELETE FROM shopkit_point_expiry_notices WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_orders SET customer_id = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_turnover SET customer_id = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_point_entries SET customer_id = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_point_conversions SET customer_id = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_balance_entries SET customer_id = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_redemptions SET customer_id = NULL, bank_name = NULL, bank_number = NULL, bank_owner = NULL, address_json = NULL WHERE customer_id = ?', row.id)
  sql.exec('UPDATE shopkit_po_members SET customer_id = NULL WHERE customer_id = ?', row.id)
  return { ok: true }
}

/**
 * At checkout (inside its transaction): the signed-in customer, else the customer with the buyer's email, made as
 * Tamu when there is none. Fills
 * an empty phone, keeps a newsletter yes, and saves the address when the customer does not have it yet.
 */
export function checkoutCustomer(sql: SqlStorage, buyer: { email: string; name: string; phone: string; newsletter: boolean }, address: { district: string; address: string; postalCode: string } | null, signedIn: number | null = null): number | null {
  const email = buyer.email.trim().toLowerCase()
  if (!email && signedIn === null) return null
  const now = Date.now()
  let row = signedIn !== null ? sql.exec<{ id: number; phone: string }>('SELECT id, phone FROM shopkit_customers WHERE id = ?', signedIn).toArray()[0] : undefined
  if (!row && !email) return null
  row ??= sql.exec<{ id: number; phone: string }>('SELECT id, phone FROM shopkit_customers WHERE email = ?', email).toArray()[0]
  if (!row) {
    row = sql.exec<{ id: number; phone: string }>(`INSERT INTO shopkit_customers (code, first_name, email, phone, newsletter, type, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'guest', ?, ?) RETURNING id, phone`, newCode(sql), buyer.name, email, buyer.phone, buyer.newsletter ? 1 : 0, now, now).one()
  } else {
    sql.exec(`UPDATE shopkit_customers SET phone = CASE WHEN phone = '' THEN ? ELSE phone END, newsletter = max(newsletter, ?), updated_at = ? WHERE id = ?`, buyer.phone, buyer.newsletter ? 1 : 0, now, row.id)
  }
  if (address) {
    const known = sql.exec(`SELECT 1 FROM shopkit_customer_addresses WHERE customer_id = ? AND district = ? AND lower(trim(address)) = lower(trim(?))`, row.id, address.district, address.address).toArray().length
    const count = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_customer_addresses WHERE customer_id = ?', row.id).one().n
    if (!known && count < 10) sql.exec('INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, ?, ?, ?, ?, ?, ?)',
      row.id, count, buyer.name, buyer.phone, address.district, address.address, address.postalCode)
  }
  return row.id
}

/** Grup Reseller: name, notes, and how many customers are in it. */
export function listResellerGroups(sql: SqlStorage): ResellerGroup[] {
  const rows: ResellerGroup[] = sql.exec<Omit<ResellerGroup, 'inPointsFor' | 'onlyPointsGroup'>>(`SELECT g.id, g.name, g.notes, g.created_at, (SELECT count(*) FROM shopkit_customers c WHERE c.reseller_group_id = g.id) AS members
    FROM shopkit_reseller_groups g ORDER BY g.name COLLATE NOCASE`).toArray()
  const pointsFor = parsePointsFor(getSetting(sql, 'shopkit.pointsFor'))
  if (!Array.isArray(pointsFor)) return rows
  const only = pointsFor.length === 1
  return rows.map((g) => {
    const inPointsFor = pointsFor.includes(g.id)
    return inPointsFor ? { ...g, inPointsFor: true, onlyPointsGroup: only } : g
  })
}

/** Adds (`id` null) or renames a group. Null for an unknown id. */
export function saveResellerGroup(sql: SqlStorage, input: ResellerGroupInput, id: number | null): ResellerGroup | FieldErrors | null {
  if (id !== null && !sql.exec('SELECT 1 FROM shopkit_reseller_groups WHERE id = ?', id).toArray().length) return null
  if (sql.exec('SELECT 1 FROM shopkit_reseller_groups WHERE name = ? AND id IS NOT ?', input.name, id).toArray().length) return { errors: { name: 'Nama grup sudah dipakai.' } }
  const saved = id === null
    ? sql.exec<{ id: number }>('INSERT INTO shopkit_reseller_groups (name, notes, created_at) VALUES (?, ?, ?) RETURNING id', input.name, input.notes, Date.now()).one().id
    : (sql.exec('UPDATE shopkit_reseller_groups SET name = ?, notes = ? WHERE id = ?', input.name, input.notes, id), id)
  return listResellerGroups(sql).find((g) => g.id === saved)!
}

/** Deletes a group: its members become ordinary customers, products drop its prices, and `shopkit.pointsFor` drops its id. */
export function deleteResellerGroup(sql: SqlStorage, id: number): { ok: true } | null {
  if (!sql.exec('DELETE FROM shopkit_reseller_groups WHERE id = ? RETURNING id', id).toArray().length) return null
  sql.exec('UPDATE shopkit_customers SET reseller_group_id = NULL WHERE reseller_group_id = ?', id)
  sql.exec('DELETE FROM shopkit_reseller_prices WHERE group_id = ?', id)
  const pointsFor = parsePointsFor(getSetting(sql, 'shopkit.pointsFor'))
  if (Array.isArray(pointsFor) && pointsFor.includes(id)) {
    putSetting(sql, 'shopkit.pointsFor', JSON.stringify(pointsFor.filter((x) => x !== id)), null)
  }
  return { ok: true }
}
