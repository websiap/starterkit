// Paket B Stage 2: Saldo Pelanggan (Durable Object only).
// All ledger writes go strictly through `ledger.ts` (`postBalance`).
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting, putSetting } from '@/features/settings/server'
import {
  BALANCE_ADJUST_MAX,
  type AdjustBalanceInput,
  type BalanceCustomerRow,
  type BalanceEntryKind,
  type BalanceMonthlyRow,
  type BalanceOverview,
  type BalanceReconcileResult,
  type BalanceSettingsView,
  type CustomerBalanceEntry,
  type CustomerBalanceView,
  type StoreBalanceEntry,
  type StoreBalanceView,
} from './balance-contract'
import { customerSessionOf } from './rewards'
import { rupiah } from './format'
import { balanceOf, postBalance } from './ledger'
import { queueBalanceMail } from './notifications'
import { dayIn } from './report'

const PAGE_SIZE = 20
const ADJUST_LIMIT_PER_15M = 10

export const balanceEnabled = (sql: SqlStorage): boolean => !!getSetting(sql, 'shopkit.balance')

export function balanceSettings(sql: SqlStorage): BalanceSettingsView {
  const row = sql.exec<{ total_held: number; customer_count: number }>(
    'SELECT total_held, customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  return {
    enabled: balanceEnabled(sql),
    totalHeld: row?.total_held ?? 0,
    customerCount: row?.customer_count ?? 0,
  }
}

export function saveBalanceSettings(sql: SqlStorage, actorId: number, enabled: boolean): BalanceSettingsView {
  putSetting(sql, 'shopkit.balance', enabled, actorId)
  return balanceSettings(sql)
}

/** Whether any customer still holds a positive balance (O(1) summary read). */
export function hasPositiveBalance(sql: SqlStorage): boolean {
  const row = sql.exec<{ customer_count: number }>(
    'SELECT customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  return (row?.customer_count ?? 0) > 0
}

/** Exact deletion refusal reason when a customer holds a positive balance, else null. */
export function balanceDeleteBlockReason(sql: SqlStorage, customerId: number): string | null {
  const amount = balanceOf(sql, customerId)
  return amount > 0 ? `Pelanggan ini masih punya saldo ${rupiah(amount)}. Selesaikan dulu.` : null
}

/**
 * Apps > Saldo Pelanggan overview: O(1) totals + paged customers with balance > 0 (partial index)
 * + recent monthly in/out by kind (tiny summary table). Zero full ledger scans.
 */
export function balanceOverview(sql: SqlStorage, opts: { page?: number; size?: number } = {}): BalanceOverview {
  const base = balanceSettings(sql)
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const size = Math.min(50, Math.max(1, Math.floor(opts.size ?? PAGE_SIZE)))
  const offset = (page - 1) * size
  const items = sql.exec<{ code: string; first_name: string; last_name: string; email: string; amount: number; valid_until: string | null; updated_at: number }>(
    `SELECT c.code, c.first_name, c.last_name, c.email, b.amount, b.valid_until, b.updated_at
     FROM shopkit_customer_balances b
     JOIN shopkit_customers c ON c.id = b.customer_id
     WHERE b.amount > 0
     ORDER BY b.amount DESC, b.customer_id ASC
     LIMIT ? OFFSET ?`,
    size, offset,
  ).toArray().map<BalanceCustomerRow>((r) => ({
    code: r.code,
    name: `${r.first_name} ${r.last_name}`.trim() || r.email || r.code,
    email: r.email,
    amount: r.amount,
    validUntil: r.valid_until,
    updatedAt: r.updated_at,
  }))
  const monthly = sql.exec<{ month: string; kind: BalanceEntryKind; in_amount: number; out_amount: number }>(
    `SELECT month, kind, in_amount, out_amount
     FROM shopkit_balance_monthly
     ORDER BY month DESC, kind ASC
     LIMIT 120`,
  ).toArray().map<BalanceMonthlyRow>((r) => ({
    month: r.month,
    kind: r.kind,
    inAmount: r.in_amount,
    outAmount: r.out_amount,
  }))
  return {
    ...base,
    customers: { items, total: base.customerCount, page, pageSize: size },
    monthly,
  }
}

/**
 * Cocokkan: read-only full verification of `shopkit_balance_entries` against `shopkit_customer_balances`,
 * `shopkit_balance_totals`, and `shopkit_balance_monthly`. Changes nothing and names every difference found.
 */
export function reconcileBalances(sql: SqlStorage): BalanceReconcileResult {
  const tz = getSetting(sql, 'shopkit.timezone')
  const differences: string[] = []
  const running = new Map<number, number>()
  const monthlyCalc = new Map<string, { inAmount: number; outAmount: number }>()
  let checkedEntries = 0
  let allDeltaSum = 0

  const entries = sql.exec<{ id: number; customer_id: number | null; delta: number; after: number; kind: BalanceEntryKind; at: number }>(
    'SELECT id, customer_id, delta, after, kind, at FROM shopkit_balance_entries ORDER BY id ASC',
  ).toArray()

  for (const e of entries) {
    checkedEntries++
    allDeltaSum += e.delta
    if (e.customer_id !== null) {
      const next = (running.get(e.customer_id) ?? 0) + e.delta
      if (next !== e.after) {
        differences.push(`Catatan #${e.id} (pelanggan #${e.customer_id}): saldo tertulis ${rupiah(e.after)}, hitungan ${rupiah(next)}.`)
      }
      running.set(e.customer_id, e.after)
    }
    const month = dayIn(e.at, tz).slice(0, 7)
    const key = `${month}|${e.kind}`
    const bucket = monthlyCalc.get(key) ?? { inAmount: 0, outAmount: 0 }
    if (e.delta > 0) bucket.inAmount += e.delta
    else bucket.outAmount += -e.delta
    monthlyCalc.set(key, bucket)
  }

  // Compare every customer summary row against the ledger.
  const summaryRows = sql.exec<{ customer_id: number; code: string | null; amount: number }>(
    `SELECT b.customer_id, c.code, b.amount
     FROM shopkit_customer_balances b
     LEFT JOIN shopkit_customers c ON c.id = b.customer_id`,
  ).toArray()
  const summaryMap = new Map<number, number>()
  let summarySum = 0
  let positiveCount = 0
  for (const row of summaryRows) {
    summaryMap.set(row.customer_id, row.amount)
    summarySum += row.amount
    if (row.amount > 0) positiveCount++
    const ledgerAmt = running.get(row.customer_id) ?? 0
    if (row.amount !== ledgerAmt) {
      const label = row.code ?? `#${row.customer_id}`
      differences.push(`Pelanggan ${label}: ringkasan ${rupiah(row.amount)}, buku besar ${rupiah(ledgerAmt)}.`)
    }
  }
  for (const [custId, ledgerAmt] of running) {
    if (!summaryMap.has(custId) && ledgerAmt !== 0) {
      differences.push(`Pelanggan #${custId}: buku besar ${rupiah(ledgerAmt)}, baris ringkasan tidak ada.`)
    }
  }

  // Compare global totals row.
  const totals = sql.exec<{ total_held: number; customer_count: number }>(
    'SELECT total_held, customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  if (!totals) {
    differences.push('Baris total saldo tidak ditemukan.')
  } else {
    if (totals.total_held !== summarySum) {
      differences.push(`Total saldo tertulis ${rupiah(totals.total_held)}, jumlah ringkasan ${rupiah(summarySum)}.`)
    }
    if (totals.total_held !== allDeltaSum) {
      differences.push(`Total saldo tertulis ${rupiah(totals.total_held)}, jumlah seluruh catatan ${rupiah(allDeltaSum)}.`)
    }
    if (totals.customer_count !== positiveCount) {
      differences.push(`Jumlah pelanggan bersaldo tertulis ${totals.customer_count}, hitungan ${positiveCount}.`)
    }
  }

  // Compare monthly summary table.
  const monthlyRows = sql.exec<{ month: string; kind: BalanceEntryKind; in_amount: number; out_amount: number }>(
    'SELECT month, kind, in_amount, out_amount FROM shopkit_balance_monthly',
  ).toArray()
  const monthlyMap = new Map<string, { inAmount: number; outAmount: number }>()
  for (const m of monthlyRows) {
    const key = `${m.month}|${m.kind}`
    monthlyMap.set(key, { inAmount: m.in_amount, outAmount: m.out_amount })
    const expected = monthlyCalc.get(key) ?? { inAmount: 0, outAmount: 0 }
    if (m.in_amount !== expected.inAmount || m.out_amount !== expected.outAmount) {
      differences.push(`Bulan ${m.month} (${m.kind}): ringkasan +${rupiah(m.in_amount)}/−${rupiah(m.out_amount)}, hitungan +${rupiah(expected.inAmount)}/−${rupiah(expected.outAmount)}.`)
    }
  }
  for (const [key, expected] of monthlyCalc) {
    if (!monthlyMap.has(key) && (expected.inAmount > 0 || expected.outAmount > 0)) {
      const [month, kind] = key.split('|')
      differences.push(`Bulan ${month} (${kind}): catatan ada (+${rupiah(expected.inAmount)}/−${rupiah(expected.outAmount)}), ringkasan tidak ada.`)
    }
  }

  const checkedCustomers = new Set([...running.keys(), ...summaryMap.keys()]).size
  return { ok: differences.length === 0, checkedCustomers, checkedEntries, differences }
}

/** Admin Customer Detail Saldo card data (balance, validUntil, paginated history 20/page). */
export function customerBalance(sql: SqlStorage, code: string, page = 1): CustomerBalanceView | null {
  const c = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  if (!c) return null
  const enabled = balanceEnabled(sql)
  const bal = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    c.id,
  ).toArray()[0]
  const safePage = Math.max(1, Math.floor(page))
  const total = sql.exec<{ n: number }>(
    'SELECT count(*) AS n FROM shopkit_balance_entries WHERE customer_id = ?',
    c.id,
  ).one().n
  const items = sql.exec<{
    id: number; delta: number; after: number; kind: BalanceEntryKind; order_number: string | null; reason: string; actor: string | null; at: number
  }>(
    `SELECT e.id, e.delta, e.after, e.kind, o.number AS order_number, e.reason,
            CASE WHEN u.display_name <> '' THEN u.display_name ELSE u.username END AS actor, e.at
     FROM shopkit_balance_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    c.id, PAGE_SIZE, (safePage - 1) * PAGE_SIZE,
  ).toArray().map<CustomerBalanceEntry>((r) => ({
    id: r.id,
    delta: r.delta,
    after: r.after,
    kind: r.kind,
    orderNumber: r.order_number,
    reason: r.reason,
    actor: r.actor,
    at: r.at,
  }))
  return {
    enabled,
    canHoldBalance: c.type === 'login',
    amount: bal?.amount ?? 0,
    validUntil: bal?.valid_until ?? null,
    history: { items, total, page: safePage, pageSize: PAGE_SIZE },
  }
}

/**
 * Staff Ubah Saldo: atomic check-and-write inside a single Durable Object transaction.
 * Refuses when balance feature is off, customer cannot sign in, seen balance changed, or result < 0.
 * Rate-limited to 10 changes per customer in 15 minutes.
 */
export function adjustBalance(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  actorId: number,
  code: string,
  input: AdjustBalanceInput,
  origin: string,
  now = Date.now(),
): { ok: true; amount: number; entryId: number; mailQueued: boolean } | { status: 409 | 429; error: string } | { errors: Record<string, string> } | null {
  return storage.transactionSync(() => {
    const { sql } = storage
    if (!balanceEnabled(sql)) {
      return { status: 409, error: 'Saldo Pelanggan sedang dimatikan.' }
    }
    const c = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE code = ?', code).toArray()[0]
    if (!c) return null
    if (c.type !== 'login') {
      return { status: 409, error: 'Saldo hanya untuk pelanggan yang bisa login.' }
    }
    const delta = input.direction === 'add' ? input.amount : -input.amount
    if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > BALANCE_ADJUST_MAX) {
      return { errors: { amount: 'Isi jumlah antara Rp1 sampai Rp10.000.000.' } }
    }
    const current = balanceOf(sql, c.id)
    if (current !== input.seen) {
      return { status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    if (current + delta < 0) {
      return { status: 409, error: 'Saldo tidak cukup.' }
    }
    const limited = reserveAttemptKeys(sql, [[`shopkit:balance:${c.id}`, ADJUST_LIMIT_PER_15M]])
    if (limited) return { status: 429, error: limited.error }

    const month = dayIn(now, getSetting(sql, 'shopkit.timezone')).slice(0, 7)
    const entry = postBalance(sql, {
      customerId: c.id,
      delta,
      kind: 'staff',
      month,
      reason: input.reason,
      actorId,
      at: now,
    })
    let mailQueued = false
    if (delta > 0) {
      mailQueued = queueBalanceMail(sql, 'balance_added', c.id, origin, {
        balance_amount: rupiah(delta),
        balance_after: rupiah(entry.after),
        balance_reason: input.reason,
        balance_link: `${origin}/akun/saldo`,
      })
    }
    return { ok: true, amount: entry.after, entryId: entry.id, mailQueued }
  })
}

/** Cheap summary for `/akun`: returns `{ amount }` when feature is on OR customer holds a positive balance, else null. */
export function balanceSummary(sql: SqlStorage, sessionHash: string | null, now = Date.now()): { amount: number } | null {
  const on = balanceEnabled(sql)
  if (!on && !sessionHash) return null
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const amount = balanceOf(sql, session.customerId)
  if (!on && amount <= 0) return null
  return { amount }
}

/** Customer's own `/akun/saldo` view (strict TC-52: session only, no staff names, no internal ids). */
export function storeBalance(sql: SqlStorage, sessionHash: string | null, page = 1, now = Date.now()): StoreBalanceView | null {
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const enabled = balanceEnabled(sql)
  const bal = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    session.customerId,
  ).toArray()[0]
  const amount = bal?.amount ?? 0
  if (!enabled && amount <= 0) return null
  const safePage = Math.max(1, Math.floor(page))
  const rows = sql.exec<{ id: number; delta: number; after: number; kind: BalanceEntryKind; order_number: string | null; reason: string; at: number }>(
    `SELECT e.id, e.delta, e.after, e.kind, o.number AS order_number, e.reason, e.at
     FROM shopkit_balance_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    session.customerId, PAGE_SIZE + 1, (safePage - 1) * PAGE_SIZE,
  ).toArray()
  const hasMore = rows.length > PAGE_SIZE
  return {
    asStaff: session.isStaff,
    enabled,
    amount,
    validUntil: bal?.valid_until ?? null,
    history: {
      items: rows.slice(0, PAGE_SIZE).map<StoreBalanceEntry>((r) => ({
        id: r.id,
        delta: r.delta,
        after: r.after,
        kind: r.kind,
        orderNumber: r.order_number,
        reason: r.reason,
        at: r.at,
      })),
      page: safePage,
      pageSize: PAGE_SIZE,
      hasMore,
    },
  }
}
