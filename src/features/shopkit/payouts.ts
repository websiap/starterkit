// Paket B Stage 3 (16m Part 2): Affiliate payouts, optional Potongan pajak (Rp), Batalkan Pencairan,
// and Home payout reminder (Durable Object only).
import { getSetting } from '@/features/settings/server'
import {
  AFFILIATE_PAYOUT_BATCH_MAX,
  AFFILIATE_REASON_MAX,
  AFFILIATE_REASON_MIN,
  formatPayoutMonths,
  formatShortDate,
  type AffiliatePayoutCandidateView,
  type AffiliatePayoutMethod,
  type AffiliatePayoutView,
  type AffiliateStatus,
  type PayoutBatchInput,
  type PayoutIneligibleReason,
  type PayoutStatus,
} from './affiliate-contract'
import { balanceEnabled, effectiveBalanceOf } from './balance'
import { getPayoutReminderCache, invalidatePayoutReminder, setPayoutReminderCache } from './cache'
import { commissionBalanceOf, postCommission, settleCommission } from './commissions'
import type { FieldErrors } from './contract'
import { rupiah } from './format'
import { postBalance } from './ledger'
import { queueCustomerMail } from './notifications'
import { addDays, dayIn } from './report'
import { maskBankNumber } from './rewards'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const PAGE_SIZE = 20

const monthStartOf = (day: string) => `${day.slice(0, 7)}-01`
const cutoffDayOf = (day: string) => addDays(monthStartOf(day), -1)

export type PayableInfo = {
  cutoffDay: string
  monthStart: string
  totalBalance: number
  holdbackAmount: number
  payableAmount: number
  orderIds: number[]
  months: string[]
}

/**
 * Computes what can be paid out up to `cutoffDay` (last day of last month, store's time zone).
 * Reads only this month's ledger entries via `shopkit_commission_entries_eff` (never full history).
 * Including `'order_adjust'` in the holdback ensures a same-month refund of a this-month order does NOT
 * lower last month's payout (Case C), while a refund of an old-month order DOES lower it (Case D).
 */
export function payableForAffiliate(
  sql: SqlStorage,
  affiliateId: number,
  now = Date.now(),
  opts: { settleDue?: boolean; includeOrders?: boolean } = {},
): PayableInfo {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const monthStart = monthStartOf(today)
  const cutoffDay = cutoffDayOf(today)

  if (opts.settleDue) {
    const due = sql.exec<{ order_id: number }>(
      "SELECT order_id FROM shopkit_commissions INDEXED BY shopkit_commissions_aff_state WHERE affiliate_id = ? AND state = 'pending' AND ready_at IS NOT NULL AND ready_at <= ?",
      affiliateId, now,
    ).toArray()
    for (const d of due) settleCommission(sql, d.order_id, now)
  }

  const totalBalance = commissionBalanceOf(sql, affiliateId).total
  const holdbackAmount = sql.exec<{ s: number }>(
    `SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries INDEXED BY shopkit_commission_entries_eff
     WHERE affiliate_id = ? AND effective_day >= ? AND base_day >= ?
       AND (kind IN ('order', 'order_adjust') OR (kind = 'staff' AND delta > 0))`,
    affiliateId, monthStart, monthStart,
  ).one().s

  // Never pay more than the current ledger total, never negative.
  const payableAmount = Math.max(0, Math.min(totalBalance, totalBalance - holdbackAmount))

  let orderIds: number[] = []
  let months: string[] = []
  if (opts.includeOrders) {
    const readyRows = sql.exec<{ order_id: number; ready_day: string }>(
      "SELECT order_id, ready_day FROM shopkit_commissions WHERE affiliate_id = ? AND state = 'ready' AND ready_day IS NOT NULL AND ready_day <= ? ORDER BY ready_day ASC, order_id ASC",
      affiliateId, cutoffDay,
    ).toArray()
    orderIds = readyRows.map((r) => r.order_id)
    const set = new Set<string>()
    for (const r of readyRows) set.add(r.ready_day.slice(0, 7))
    if (set.size === 0 && payableAmount > 0) set.add(cutoffDay.slice(0, 7))
    months = [...set].sort()
  }

  return { cutoffDay, monthStart, totalBalance, holdbackAmount, payableAmount, orderIds, months }
}

function payoutIneligibleReason(
  payable: number,
  minPayout: number,
  balOn: boolean,
  aff: { payout_method: AffiliatePayoutMethod; customer_id: number | null; bank_name: string | null; bank_number: string | null; bank_owner: string | null },
): PayoutIneligibleReason | null {
  if (payable < minPayout) return 'below_min'
  if (aff.payout_method === 'balance') {
    if (!balOn) return 'balance_off'
    if (aff.customer_id === null) return 'no_customer'
  } else if (!aff.bank_name || !aff.bank_number || !aff.bank_owner) {
    return 'no_bank'
  }
  return null
}

/**
 * Lists payout candidates for `tab Pencairan` (`affiliate.payout`). Scans only `shopkit_affiliate_balances`
 * rows with `total_balance > 0` and checks only this month's entries per candidate.
 */
export function listPayoutCandidates(
  sql: SqlStorage,
  now = Date.now(),
  opts: { page?: number } = {},
): { items: AffiliatePayoutCandidateView[]; total: number; today: string; cutoffDay: string; balanceEnabled: boolean; minPayout: number; page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const monthStart = monthStartOf(today)
  const cutoffDay = cutoffDayOf(today)
  const minPayout = Number(getSetting(sql, 'shopkit.affiliateMinPayout') || 50_000)
  const balOn = balanceEnabled(sql)

  // Fetch all positive balances via partial index `shopkit_affiliate_balances_pos`.
  const positives = sql.exec<{ affiliate_id: number; total_balance: number }>(
    'SELECT affiliate_id, total_balance FROM shopkit_affiliate_balances WHERE total_balance > 0 ORDER BY total_balance DESC, affiliate_id ASC',
  ).toArray()
  if (positives.length === 0) {
    return { items: [], total: 0, today, cutoffDay, balanceEnabled: balOn, minPayout, page, pageSize: PAGE_SIZE }
  }

  // Filter to affiliates whose payable amount > 0 (one fast index seek per positive balance for this month only).
  const payableList: { affiliateId: number; totalBalance: number; holdback: number; payable: number }[] = []
  for (const row of positives) {
    const holdback = sql.exec<{ s: number }>(
      `SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries INDEXED BY shopkit_commission_entries_eff
       WHERE affiliate_id = ? AND effective_day >= ? AND base_day >= ?
         AND (kind IN ('order', 'order_adjust') OR (kind = 'staff' AND delta > 0))`,
      row.affiliate_id, monthStart, monthStart,
    ).one().s
    const payable = Math.max(0, Math.min(row.total_balance, row.total_balance - holdback))
    if (payable > 0) {
      payableList.push({ affiliateId: row.affiliate_id, totalBalance: row.total_balance, holdback, payable })
    }
  }

  const total = payableList.length
  const slice = payableList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const items: AffiliatePayoutCandidateView[] = []

  for (const entry of slice) {
    const aff = sql.exec<{
      id: number; customer_id: number | null; code: string; status: AffiliateStatus; payout_method: AffiliatePayoutMethod
      bank_name: string | null; bank_number: string | null; bank_owner: string | null
      customer_code: string | null; first_name: string | null; last_name: string | null
    }>(
      `SELECT a.id, a.customer_id, a.code, a.status, a.payout_method, a.bank_name, a.bank_number, a.bank_owner,
              c.code AS customer_code, c.first_name, c.last_name
       FROM shopkit_affiliates a LEFT JOIN shopkit_customers c ON c.id = a.customer_id WHERE a.id = ?`,
      entry.affiliateId,
    ).one()

    const readyRows = sql.exec<{ ready_day: string }>(
      "SELECT ready_day FROM shopkit_commissions WHERE affiliate_id = ? AND state = 'ready' AND ready_day IS NOT NULL AND ready_day <= ?",
      entry.affiliateId, cutoffDay,
    ).toArray()
    const monthSet = new Set<string>()
    for (const r of readyRows) monthSet.add(r.ready_day.slice(0, 7))
    if (monthSet.size === 0) monthSet.add(cutoffDay.slice(0, 7))

    const reason = payoutIneligibleReason(entry.payable, minPayout, balOn, aff)

    items.push({
      affiliateId: aff.id,
      code: aff.code,
      name: aff.customer_code ? `${aff.first_name ?? ''} ${aff.last_name ?? ''}`.trim() : null,
      customerCode: aff.customer_code,
      status: aff.status,
      payoutMethod: aff.payout_method,
      bankName: aff.bank_name,
      bankNumber: aff.bank_number,
      bankOwner: aff.bank_owner,
      totalBalance: entry.totalBalance,
      payableAmount: entry.payable,
      holdbackAmount: entry.holdback,
      minPayout,
      eligible: reason === null,
      reason,
      orderCount: readyRows.length,
      months: [...monthSet].sort(),
    })
  }

  return { items, total, today, cutoffDay, balanceEnabled: balOn, minPayout, page, pageSize: PAGE_SIZE }
}

export type PayoutBatchItemResult =
  | { affiliateId: number; code: string; ok: true; payoutId: number; method: AffiliatePayoutMethod; grossAmount: number; taxAmount: number; netAmount: number; duplicate?: boolean }
  | { affiliateId: number; code: string; ok: false; status: 404 | 409 | 422; error: string }

/**
 * Pays one or more affiliates (up to 25). Each affiliate runs in its own `transactionSync` so one failure never
 * aborts the others; every payout is idempotent via `idempotencyKey` and checks `seenAmount` before writing.
 */
export function createPayoutBatch(
  storage: Storage,
  actorId: number,
  input: PayoutBatchInput,
  now = Date.now(),
  origin = '',
): { results: PayoutBatchItemResult[] } {
  const results: PayoutBatchItemResult[] = []
  const items = input.items.slice(0, AFFILIATE_PAYOUT_BATCH_MAX)
  const minPayout = Number(getSetting(storage.sql, 'shopkit.affiliateMinPayout') || 50_000)

  for (const item of items) {
    const itemKey = `${input.idempotencyKey}:${item.affiliateId}`
    const outcome = storage.transactionSync((): PayoutBatchItemResult => {
      const sql = storage.sql
      const aff = sql.exec<{
        id: number; customer_id: number | null; code: string; payout_method: AffiliatePayoutMethod
        bank_name: string | null; bank_number: string | null; bank_owner: string | null
      }>(
        'SELECT id, customer_id, code, payout_method, bank_name, bank_number, bank_owner FROM shopkit_affiliates WHERE id = ?',
        item.affiliateId,
      ).toArray()[0]
      if (!aff) return { affiliateId: item.affiliateId, code: '', ok: false, status: 404, error: 'Anggota afiliasi tidak ditemukan.' }

      const existing = sql.exec<{ id: number; method: AffiliatePayoutMethod; gross_amount: number; tax_amount: number; net_amount: number; status: PayoutStatus }>(
        'SELECT id, method, gross_amount, tax_amount, net_amount, status FROM shopkit_affiliate_payouts WHERE idempotency_key = ?',
        itemKey,
      ).toArray()[0]
      if (existing) {
        // P4: reusing an idempotency key after cancellation must return 409, never ok.
        if (existing.status === 'cancelled') {
          return { affiliateId: aff.id, code: aff.code, ok: false, status: 409, error: 'Pencairan ini sudah dibatalkan. Muat ulang halaman.' }
        }
        return {
          affiliateId: aff.id, code: aff.code, ok: true, payoutId: existing.id,
          method: existing.method, grossAmount: existing.gross_amount, taxAmount: existing.tax_amount, netAmount: existing.net_amount, duplicate: true,
        }
      }

      // P1: verify the payout method and (for bank) account details match what staff saw on screen.
      const bankChanged = item.seenMethod === 'bank' && (
        (item.seenBankName ?? '') !== (aff.bank_name ?? '') ||
        (item.seenBankNumber ?? '') !== (aff.bank_number ?? '') ||
        (item.seenBankOwner ?? '') !== (aff.bank_owner ?? '')
      )
      if (item.seenMethod !== aff.payout_method || bankChanged) {
        return { affiliateId: aff.id, code: aff.code, ok: false, status: 409, error: 'Cara pencairan atau rekeningnya baru saja berubah. Muat ulang halaman.' }
      }

      // First settle any due-but-unhandled commissions for this affiliate so payable is exact.
      const info = payableForAffiliate(sql, aff.id, now, { settleDue: true, includeOrders: true })
      if (info.payableAmount !== item.seenAmount) {
        return { affiliateId: aff.id, code: aff.code, ok: false, status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
      }
      const gross = info.payableAmount
      if (gross < minPayout) {
        return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: `Belum mencapai pembayaran minimal (${rupiah(minPayout)}).` }
      }

      const tax = item.taxAmount
      if (aff.payout_method === 'balance') {
        if (tax > 0) return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: 'Pencairan ke Saldo tidak memiliki potongan pajak.' }
        if (!balanceEnabled(sql)) return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: 'Nyalakan Saldo Pelanggan dulu di Apps > Saldo Pelanggan.' }
        if (aff.customer_id === null) return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: 'Akun pelanggan sudah dihapus. Tidak bisa mencairkan ke Saldo.' }
      } else {
        if (!aff.bank_name || !aff.bank_number || !aff.bank_owner) {
          return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: 'Data rekening bank belum lengkap.' }
        }
        if (tax < 0 || tax >= gross) {
          return { affiliateId: aff.id, code: aff.code, ok: false, status: 422, error: 'Potongan pajak harus Rp0 atau lebih dan lebih kecil dari komisi.' }
        }
      }

      const net = gross - tax
      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      const monthsStr = info.months.join(',')

      let balanceEntryId: number | null = null
      if (aff.payout_method === 'balance') {
        const postedBal = postBalance(sql, {
          customerId: aff.customer_id!,
          delta: gross,
          kind: 'commission',
          reason: `Komisi afiliasi (${monthsStr})`,
          actorId,
          at: now,
        })
        balanceEntryId = postedBal.id
      }

      const payoutId = sql.exec<{ id: number }>(
        `INSERT INTO shopkit_affiliate_payouts (
           affiliate_id, method, gross_amount, tax_amount, net_amount, months, cutoff_day, paid_date, note,
           bank_name, bank_number, bank_owner, status, balance_entry_id, idempotency_key, actor_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?) RETURNING id`,
        aff.id,
        aff.payout_method,
        gross,
        tax,
        net,
        monthsStr,
        info.cutoffDay,
        input.paidDate,
        input.note,
        aff.payout_method === 'bank' ? aff.bank_name : null,
        aff.payout_method === 'bank' ? aff.bank_number : null,
        aff.payout_method === 'bank' ? aff.bank_owner : null,
        balanceEntryId,
        itemKey,
        actorId,
        now,
      ).one().id

      postCommission(sql, {
        affiliateId: aff.id,
        delta: -gross,
        kind: 'payout',
        effectiveDay: today,
        baseDay: null,
        reason: aff.payout_method === 'balance' ? 'Dicairkan ke Saldo' : (tax > 0 ? `Ditransfer (potongan pajak ${rupiah(tax)})` : 'Ditransfer ke rekening'),
        actorId,
        idempotencyKey: `payout-${payoutId}`,
        at: now,
      })

      for (const orderId of info.orderIds) {
        sql.exec(
          "UPDATE shopkit_commissions SET state = 'paid', paid_payout_id = ?, updated_at = ? WHERE order_id = ? AND state = 'ready'",
          payoutId, now, orderId,
        )
      }
      // Queue Komisi Dicairkan email once per succeeded payout (none for duplicates, refusals, or deleted customers).
      const mailOrigin = origin || (getSetting(sql, 'shopkit.affiliateOrigin') || '')
      if (aff.customer_id !== null && mailOrigin) {
        const amountLines = tax > 0
          ? `Komisi: ${rupiah(gross)}\nPotongan pajak: ${rupiah(tax)}\nDitransfer: ${rupiah(net)}`
          : `Jumlah: ${rupiah(gross)}`
        const target = aff.payout_method === 'balance'
          ? 'Saldo toko'
          : `${aff.bank_name ?? ''} ${aff.bank_number ? maskBankNumber(aff.bank_number) : ''}`.trim()
        queueCustomerMail(sql, 'affiliate_paid', aff.customer_id, mailOrigin, {
          affiliate_code: aff.code,
          affiliate_link: `${mailOrigin}/akun/afiliasi`,
          payout_months: formatPayoutMonths(info.months),
          payout_date: formatShortDate(input.paidDate),
          payout_amount_lines: amountLines,
          payout_target: target,
        })
      }
      invalidatePayoutReminder(sql)

      return { affiliateId: aff.id, code: aff.code, ok: true, payoutId, method: aff.payout_method, grossAmount: gross, taxAmount: tax, netAmount: net }
    })
    results.push(outcome)
  }

  return { results }
}

/**
 * Cancels a payout atomically (once only). Gives back the full gross commission (`payout_cancel`),
 * moves linked orders back to `ready` (or `cancelled` if refunded to 0 since), and for Saldo payouts
 * verifies the customer still holds enough usable balance first.
 */
export function cancelPayout(
  storage: Storage,
  actorId: number,
  payoutId: number,
  rawReason: unknown,
  now = Date.now(),
): { ok: true } | FieldErrors | { status: 404 | 409; error: string } {
  const reason = typeof rawReason === 'string' ? rawReason.trim() : ''
  if (reason.length < AFFILIATE_REASON_MIN || reason.length > AFFILIATE_REASON_MAX) {
    return { errors: { reason: `Isi alasan (${AFFILIATE_REASON_MIN}–${AFFILIATE_REASON_MAX} karakter).` } }
  }

  return storage.transactionSync(() => {
    const sql = storage.sql
    const payout = sql.exec<{
      id: number; affiliate_id: number; method: AffiliatePayoutMethod; gross_amount: number; status: PayoutStatus
    }>(
      'SELECT id, affiliate_id, method, gross_amount, status FROM shopkit_affiliate_payouts WHERE id = ?',
      payoutId,
    ).toArray()[0]
    if (!payout) return { status: 404 as const, error: 'Pencairan tidak ditemukan.' }
    if (payout.status === 'cancelled') return { status: 409 as const, error: 'Pencairan ini sudah dibatalkan.' }

    const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
    // P3: refuse cancellation for BOTH bank and balance payouts after customer account deletion.
    const aff = sql.exec<{ customer_id: number | null }>('SELECT customer_id FROM shopkit_affiliates WHERE id = ?', payout.affiliate_id).one()
    if (aff.customer_id === null) {
      return { status: 409 as const, error: 'Akun pelanggan sudah dihapus, jadi pencairan tidak bisa dibatalkan.' }
    }
    if (payout.method === 'balance') {
      if (effectiveBalanceOf(sql, aff.customer_id, today) < payout.gross_amount) {
        return { status: 409 as const, error: 'Saldo pelanggan sudah dipakai atau kedaluwarsa, jadi pencairan tidak bisa dibatalkan.' }
      }
      postBalance(sql, {
        customerId: aff.customer_id,
        delta: -payout.gross_amount,
        kind: 'commission',
        reason: `Batal pencairan komisi: ${reason}`,
        actorId,
        at: now,
      })
    }

    sql.exec(
      "UPDATE shopkit_affiliate_payouts SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ?",
      reason, actorId, now, payoutId,
    )
    postCommission(sql, {
      affiliateId: payout.affiliate_id,
      delta: payout.gross_amount,
      kind: 'payout_cancel',
      effectiveDay: today,
      baseDay: null,
      reason,
      actorId,
      idempotencyKey: `payout-cancel-${payoutId}`,
      at: now,
    })

    // Revert linked orders via settleCommission so fully refunded orders cleanly become 'cancelled'.
    const linked = sql.exec<{ order_id: number }>(
      'SELECT order_id FROM shopkit_commissions WHERE paid_payout_id = ?',
      payoutId,
    ).toArray()
    for (const row of linked) {
      sql.exec('UPDATE shopkit_commissions SET paid_payout_id = NULL, updated_at = ? WHERE order_id = ?', now, row.order_id)
      settleCommission(sql, row.order_id, now)
    }
    invalidatePayoutReminder(sql)
    return { ok: true as const }
  })
}

/** Lists payout history for `tab Pencairan` (`affiliate.payout` — includes full bank snapshot unless customer was deleted). */
export function listPayouts(
  sql: SqlStorage,
  opts: { status?: string; affiliateCode?: string; page?: number } = {},
): { items: AffiliatePayoutView[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const where: string[] = []
  const args: SqlStorageValue[] = []
  if (opts.status === 'paid' || opts.status === 'cancelled') {
    where.push('p.status = ?')
    args.push(opts.status)
  }
  if (opts.affiliateCode?.trim()) {
    where.push('a.code = ?')
    args.push(opts.affiliateCode.trim().toUpperCase())
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = sql.exec<{ n: number }>(
    `SELECT count(*) AS n FROM shopkit_affiliate_payouts p JOIN shopkit_affiliates a ON a.id = p.affiliate_id ${clause}`,
    ...args,
  ).one().n
  const rows = sql.exec<{
    id: number; affiliate_id: number; affiliate_code: string; affiliate_name: string | null
    method: AffiliatePayoutMethod; gross_amount: number; tax_amount: number; net_amount: number
    months: string; cutoff_day: string; paid_date: string; note: string
    bank_name: string | null; bank_number: string | null; bank_owner: string | null
    status: PayoutStatus; cancel_reason: string | null; cancelled_at: number | null
    actor: string | null; cancelled_by: string | null; created_at: number
  }>(
    `SELECT p.id, p.affiliate_id, a.code AS affiliate_code,
            CASE WHEN c.id IS NULL THEN NULL ELSE trim(c.first_name || ' ' || c.last_name) END AS affiliate_name,
            p.method, p.gross_amount, p.tax_amount, p.net_amount, p.months, p.cutoff_day, p.paid_date, p.note,
            p.bank_name, p.bank_number, p.bank_owner, p.status, p.cancel_reason, p.cancelled_at,
            u1.username AS actor, u2.username AS cancelled_by, p.created_at
     FROM shopkit_affiliate_payouts p
     JOIN shopkit_affiliates a ON a.id = p.affiliate_id
     LEFT JOIN shopkit_customers c ON c.id = a.customer_id
     LEFT JOIN users u1 ON u1.id = p.actor_id
     LEFT JOIN users u2 ON u2.id = p.cancelled_by
     ${clause}
     ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE, (page - 1) * PAGE_SIZE,
  ).toArray()

  return {
    items: rows.map((r) => ({
      id: r.id,
      affiliateId: r.affiliate_id,
      affiliateCode: r.affiliate_code,
      affiliateName: r.affiliate_name,
      method: r.method,
      grossAmount: r.gross_amount,
      taxAmount: r.tax_amount,
      netAmount: r.net_amount,
      months: r.months ? r.months.split(',').filter(Boolean) : [],
      cutoffDay: r.cutoff_day,
      paidDate: r.paid_date,
      note: r.note,
      bankName: r.bank_name,
      bankNumber: r.bank_number,
      bankOwner: r.bank_owner,
      status: r.status,
      cancelReason: r.cancel_reason,
      cancelledAt: r.cancelled_at,
      actor: r.actor,
      cancelledBy: r.cancelled_by,
      createdAt: r.created_at,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  }
}

/**
 * Home reminder (P2): from `Tanggal Pencairan` (short months clamped to last day) through end of month,
 * counts eligible affiliates payable now (same rule as `listPayoutCandidates`), cached per DO `WeakMap<SqlStorage>`
 * and store day so repeated Home visits read 0 rows. Invalidated synchronously on commission/payout/affiliate/settings writes.
 */
export function payoutReminderCount(sql: SqlStorage, now = Date.now()): number | null {
  const payoutDay = Number(getSetting(sql, 'shopkit.affiliatePayoutDay') || 0)
  if (!Number.isInteger(payoutDay) || payoutDay < 1 || payoutDay > 31) return null
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  if (d < Math.min(payoutDay, lastDay)) return null

  const cached = getPayoutReminderCache(sql, today)
  if (cached.hit) return cached.count

  const monthStart = monthStartOf(today)
  const minPayout = Number(getSetting(sql, 'shopkit.affiliateMinPayout') || 50_000)
  const balOn = balanceEnabled(sql)
  const positives = sql.exec<{ affiliate_id: number; total_balance: number }>(
    'SELECT affiliate_id, total_balance FROM shopkit_affiliate_balances WHERE total_balance >= ? ORDER BY total_balance DESC',
    minPayout,
  ).toArray()
  let count = 0
  for (const row of positives) {
    const holdback = sql.exec<{ s: number }>(
      `SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries INDEXED BY shopkit_commission_entries_eff
       WHERE affiliate_id = ? AND effective_day >= ? AND base_day >= ?
         AND (kind IN ('order', 'order_adjust') OR (kind = 'staff' AND delta > 0))`,
      row.affiliate_id, monthStart, monthStart,
    ).one().s
    const payable = Math.max(0, Math.min(row.total_balance, row.total_balance - holdback))
    if (payable < minPayout) continue
    const aff = sql.exec<{
      payout_method: AffiliatePayoutMethod; customer_id: number | null
      bank_name: string | null; bank_number: string | null; bank_owner: string | null
    }>(
      'SELECT payout_method, customer_id, bank_name, bank_number, bank_owner FROM shopkit_affiliates WHERE id = ?',
      row.affiliate_id,
    ).one()
    if (payoutIneligibleReason(payable, minPayout, balOn, aff) === null) count++
  }
  const result = count > 0 ? count : null
  setPayoutReminderCache(sql, today, result)
  return result
}
