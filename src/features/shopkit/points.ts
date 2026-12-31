// Paket B Stage 1: Loyalty points (Durable Object only).
// Points come from the accumulated net turnover of a period, never summed per order:
// target = floor(readyNet / rupiah_per_point); posts (target - sum(delta where kind = 'order')).
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting, putSetting } from '@/features/settings/server'
import { formatNumber } from './format'
import { amountOf, post, postBalance, type PointEntryKind } from './ledger'
import type { CountJobProgress, CountPreview, CountStoppedInfo, PointsUse } from './points-contract'
import { addDays, dayIn, dayStart } from './report'
import { customerSessionOf, pointsExpiringDue, sendPointsExpiringNotices } from './rewards'
import { settleOrder } from './settle'

/** Usable points across currently open periods: max(0, sum of balances across usable periods). Shared by display and spending. */
export const usablePointsOf = (balances: number[]): number =>
  Math.max(0, balances.reduce((sum, b) => sum + b, 0))

const BATCH = 200
export const COUNT_STEP_MS = 60_000
export const COUNT_DAILY_LIMIT = 8_000
/** Measured at 19.08 rows written/order with Langsung jadi saldo ON (vs 6.08 OFF): 3,000/day ≈ 57k rows written, leaving Free Plan headroom. */
export const COUNT_DAILY_LIMIT_AUTO = 3_000
export const COUNT_EST_ROWS_PER_ORDER = 5
export const COUNT_EST_ROWS_PER_ORDER_AUTO = 19
export const countDailyLimit = (sql: SqlStorage): number =>
  getSetting(sql, 'shopkit.pointsUse') === 'balance' && getSetting(sql, 'shopkit.pointsAutoBalance')
    ? COUNT_DAILY_LIMIT_AUTO
    : COUNT_DAILY_LIMIT
const ADJUST_LIMIT_PER_15M = 10
const HISTORY_PAGE_SIZE = 20
const MAX_ADJUST = 1_000_000
const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH_DAY = /^0[1-3]-\d{2}$/

export type PointsWhen = 'arrived' | 'paid'
/** 'all' = every login customer, or a list containing group ids and/or 'none' ("Pelanggan tanpa grup"). */
export type PointsFor = 'all' | ('none' | number)[]

export type PointPeriodRow = {
  id: number
  first_day: string
  last_day: string | null
  usable_until: string | null
  rupiah_per_point: number
  closed_at: number | null
}

export type PointSettingsView = {
  enabled: boolean
  today: string
  timeZone: string
  from: string
  for: PointsFor
  per: number
  when: PointsWhen
  yearly: boolean
  until: string
  arrivalDays: number
  waitDays: number
  use: PointsUse
  pointValue: number
  autoBalance: boolean
  balanceEnabled: boolean
  period: {
    id: number
    firstDay: string
    lastDay: string | null
    usableUntil: string | null
    rupiahPerPoint: number
    hasEntries: boolean
  } | null
  busy: boolean
  countJob: CountJobProgress | null
  countStopped: CountStoppedInfo | null
}

export type CustomerPeriodPoints = {
  /** Null when the running period has no DB row yet (computed from current settings; never created on read). */
  periodId: number | null
  firstDay: string
  lastDay: string | null
  usableUntil: string | null
  rupiahPerPoint: number
  /** True for the period that covers today in the store's time zone. */
  running: boolean
  closed: boolean
  usable: number
  balance: number
  pending: number
  nextPointIn: number
}

export type PointHistoryEntry = {
  id: number
  periodId: number
  delta: number
  after: number
  kind: PointEntryKind
  balanceEntryId: number | null
  orderNumber: string | null
  reason: string
  actor: string | null
  at: number
}

export type CustomerPointsView = {
  periods: CustomerPeriodPoints[]
  totals: { usable: number; balance: number; pending: number }
  history: { items: PointHistoryEntry[]; total: number; page: number; pageSize: number }
}

const isValidDay = (day: string) => DAY.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day
const isValidUntil = (mmdd: string) => MONTH_DAY.test(mmdd) && isValidDay(`2025-${mmdd}`)

export function parsePointsFor(raw: string): PointsFor {
  if (raw === 'all' || raw === '') return 'all'
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return 'all'
    const out = parsed.filter((item): item is 'none' | number => item === 'none' || (typeof item === 'number' && Number.isInteger(item) && item > 0))
    return out.length ? [...new Set(out)] : []
  } catch {
    return 'all'
  }
}

export function groupAllowed(pointsFor: PointsFor, groupId: number | null): boolean {
  if (pointsFor === 'all') return true
  if (groupId === null) return pointsFor.includes('none')
  return pointsFor.includes(groupId)
}

/** Whether a customer's account type and reseller group currently earn points (matches `shouldEarnPoints`). */
export function canCustomerEarnPoints(sql: SqlStorage, customerId: number): boolean {
  const customer = sql.exec<{ type: string; g: number | null }>('SELECT type, reseller_group_id AS g FROM shopkit_customers WHERE id = ?', customerId).toArray()[0]
  if (!customer || customer.type !== 'login') return false
  return groupAllowed(parsePointsFor(getSetting(sql, 'shopkit.pointsFor')), customer.g)
}

/** Whether a newly settled order earns points. Fixed once stored on `shopkit_turnover`. */
export function shouldEarnPoints(sql: SqlStorage, customerId: number, groupId: number | null, paidDay: string, forceFrom?: string): boolean {
  const enabled = forceFrom !== undefined ? true : getSetting(sql, 'shopkit.points')
  if (!enabled) return false
  const from = forceFrom ?? getSetting(sql, 'shopkit.pointsFrom')
  if (!from || paidDay < from) return false
  const customer = sql.exec<{ type: string }>('SELECT type FROM shopkit_customers WHERE id = ?', customerId).toArray()[0]
  if (!customer || customer.type !== 'login') return false
  return groupAllowed(parsePointsFor(getSetting(sql, 'shopkit.pointsFor')), groupId)
}

export const periodHasEntries = (sql: SqlStorage, periodId: number): boolean =>
  sql.exec('SELECT 1 FROM shopkit_point_entries WHERE period_id = ? LIMIT 1', periodId).toArray().length > 0

export const periodOf = (sql: SqlStorage, periodId: number): PointPeriodRow | null =>
  sql.exec<PointPeriodRow>('SELECT * FROM shopkit_point_periods WHERE id = ?', periodId).toArray()[0] ?? null

/** Whether a period is still usable on `today` (YYYY-MM-DD in store time zone). Includes `usable_until` itself. */
export const isPeriodUsable = (period: Pick<PointPeriodRow, 'usable_until' | 'closed_at'>, today: string): boolean =>
  period.closed_at === null && (period.usable_until === null || today <= period.usable_until)

/** Whether a period has passed its closing day (`today > usable_until`) even if the alarm has not closed it yet. */
export const isPeriodPastClosing = (period: Pick<PointPeriodRow, 'usable_until' | 'closed_at'>, today: string): boolean =>
  period.closed_at === null && period.usable_until !== null && today > period.usable_until

/** Finds the period covering `paidDay`, or creates one from the current settings without overlapping any period. */
export function findOrCreatePeriod(sql: SqlStorage, paidDay: string): PointPeriodRow {
  const existing = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE first_day <= ? AND (last_day IS NULL OR last_day >= ?) ORDER BY id DESC LIMIT 1',
    paidDay, paidDay,
  ).toArray()[0]
  if (existing) return existing

  const yearly = getSetting(sql, 'shopkit.pointsYearly')
  const per = getSetting(sql, 'shopkit.pointsPer')
  const until = getSetting(sql, 'shopkit.pointsUntil') || '01-31'

  const latestEnded = sql.exec<{ last_day: string | null }>(
    'SELECT last_day FROM shopkit_point_periods WHERE last_day IS NOT NULL AND last_day < ? ORDER BY last_day DESC LIMIT 1',
    paidDay,
  ).toArray()[0]?.last_day ?? null
  const earliestAfter = sql.exec<{ first_day: string }>(
    'SELECT first_day FROM shopkit_point_periods WHERE first_day > ? ORDER BY first_day ASC LIMIT 1',
    paidDay,
  ).toArray()[0]?.first_day ?? null

  if (!yearly) {
    // Keep at most one open-ended running period: if one exists after the latest ended period, expand its first_day back.
    const open = sql.exec<PointPeriodRow>(
      'SELECT * FROM shopkit_point_periods WHERE last_day IS NULL AND usable_until IS NULL AND closed_at IS NULL ORDER BY id DESC LIMIT 1',
    ).toArray()[0]
    if (open) {
      const priorEnd = sql.exec<{ last_day: string | null }>(
        'SELECT last_day FROM shopkit_point_periods WHERE last_day IS NOT NULL AND last_day < ? ORDER BY last_day DESC LIMIT 1',
        open.first_day,
      ).toArray()[0]?.last_day ?? null
      if (priorEnd === null || paidDay > priorEnd) {
        if (paidDay < open.first_day) {
          return sql.exec<PointPeriodRow>(
            'UPDATE shopkit_point_periods SET first_day = ? WHERE id = ? RETURNING *',
            paidDay, open.id,
          ).one()
        }
        return open
      }
    }
    const firstDay = latestEnded ? addDays(latestEnded, 1) : paidDay
    // If an earlier period sits before another period, bound last_day so periods never overlap.
    if (earliestAfter) {
      const lastDay = addDays(earliestAfter, -1)
      return sql.exec<PointPeriodRow>(
        'INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, NULL, ?, NULL) RETURNING *',
        firstDay, lastDay, per,
      ).one()
    }
    return sql.exec<PointPeriodRow>(
      'INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, NULL, NULL, ?, NULL) RETURNING *',
      firstDay, per,
    ).one()
  }

  const year = paidDay.slice(0, 4)
  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const firstDay = latestEnded && latestEnded >= yearStart ? addDays(latestEnded, 1) : yearStart
  const lastDay = earliestAfter && earliestAfter <= yearEnd ? addDays(earliestAfter, -1) : yearEnd
  const usableUntil = `${Number(year) + 1}-${until}`
  return sql.exec<PointPeriodRow>(
    'INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, ?, NULL) RETURNING *',
    firstDay, lastDay, usableUntil, per,
  ).one()
}

/**
 * Reconciles `shopkit_point_entries` for one customer and period from `shopkit_turnover`.
 * If the period is past its closing day and not closed yet, closes that customer first (no point changes after closing).
 */
export function settlePoints(sql: SqlStorage, customerId: number, periodId: number, orderId: number | null, now = Date.now()): void {
  const period = periodOf(sql, periodId)
  if (!period || period.closed_at !== null) return
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  if (isPeriodPastClosing(period, today)) {
    closeCustomerPeriod(sql, customerId, period, now)
    return
  }

  const sums = sql.exec<{ ready_net: number }>(
    `SELECT coalesce(sum(CASE WHEN ready = 1 THEN net ELSE 0 END), 0) AS ready_net
     FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1`,
    customerId, periodId,
  ).one()
  const target = Math.floor(sums.ready_net / period.rupiah_per_point)
  const given = sql.exec<{ n: number }>(
    `SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries
     WHERE customer_id = ? AND period_id = ? AND kind = 'order'`,
    customerId, periodId,
  ).one().n
  const diff = target - given
  if (diff !== 0) {
    post(sql, 'shopkit_point_entries', {
      customerId, periodId, delta: diff, kind: 'order', orderId, reason: '', actorId: null, at: now,
    })
  }
}

/** Closes every unclosed period past its closing day for one customer (safe to call before spending when alarm is late). */
export function closePastPeriodsForCustomer(sql: SqlStorage, customerId: number, now = Date.now()): void {
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const past = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL AND usable_until < ? ORDER BY usable_until ASC, id ASC',
    today,
  ).toArray()
  for (const period of past) {
    closeCustomerPeriod(sql, customerId, period, now)
  }
}

/**
 * Closes one period for one customer (idempotent and safe to interrupt/resume):
 * 1. Settles any waiting rows that genuinely became ready before `usable_until`.
 * 2. Moves remaining waiting rows to the next period.
 * 3. Expires any positive balance, or carries any negative balance into the next period.
 * 4. Settles the next period.
 */
export function closeCustomerPeriod(sql: SqlStorage, customerId: number, period: PointPeriodRow, now = Date.now()): void {
  if (period.closed_at !== null || period.usable_until === null) return
  const timeZone = getSetting(sql, 'shopkit.timezone')
  // Closing happens at the start of the day AFTER usable_until, so usable_until itself stays usable all day.
  const closeAt = dayStart(addDays(period.usable_until, 1), timeZone)

  // Step 1: any order that became ready before closing day belongs to the closing period (even if alarm ran late).
  const preReady = sql.exec<{ order_id: number }>(
    `SELECT order_id FROM shopkit_turnover
     WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 0 AND ready_at IS NOT NULL AND ready_at < ?`,
    customerId, period.id, closeAt,
  ).toArray()
  if (preReady.length > 0) {
    for (const r of preReady) {
      sql.exec('UPDATE shopkit_turnover SET ready = 1 WHERE order_id = ?', r.order_id)
    }
    const sums = sql.exec<{ ready_net: number }>(
      `SELECT coalesce(sum(net), 0) AS ready_net FROM shopkit_turnover
       WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 1`,
      customerId, period.id,
    ).one()
    const target = Math.floor(sums.ready_net / period.rupiah_per_point)
    const given = sql.exec<{ n: number }>(
      `SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries
       WHERE customer_id = ? AND period_id = ? AND kind = 'order'`,
      customerId, period.id,
    ).one().n
    const diff = target - given
    if (diff !== 0) {
      post(sql, 'shopkit_point_entries', {
        customerId, periodId: period.id, delta: diff, kind: 'order', orderId: preReady.at(-1)!.order_id, reason: '', actorId: null, at: now,
      })
    }
  }

  const waiting = sql.exec<{ order_id: number }>(
    'SELECT order_id FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 0',
    customerId, period.id,
  ).toArray()
  const balance = amountOf(sql, 'shopkit_point_entries', customerId, period.id)
  if (!waiting.length && balance === 0) return

  const nextDay = addDays(period.last_day ?? dayIn(closeAt - 1, timeZone), 1)
  const nextPeriod = waiting.length > 0 || balance < 0 ? findOrCreatePeriod(sql, nextDay) : null

  if (waiting.length > 0 && nextPeriod) {
    sql.exec(
      'UPDATE shopkit_turnover SET period_id = ? WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 0',
      nextPeriod.id, customerId, period.id,
    )
  }

  if (balance > 0) {
    post(sql, 'shopkit_point_entries', {
      customerId, periodId: period.id, delta: -balance, kind: 'expire', reason: 'Poin hangus', actorId: null, at: now,
    })
  } else if (balance < 0 && nextPeriod) {
    post(sql, 'shopkit_point_entries', {
      customerId, periodId: period.id, delta: -balance, kind: 'carry', reason: 'Dipindah ke periode berikutnya', actorId: null, at: now,
    })
    post(sql, 'shopkit_point_entries', {
      customerId, periodId: nextPeriod.id, delta: balance, kind: 'carry', reason: 'Sisa minus periode sebelumnya', actorId: null, at: now,
    })
  }

  if (nextPeriod) settlePoints(sql, customerId, nextPeriod.id, null, now)
}

/** Counts paid orders from `fromDay` (YYYY-MM-DD in store time zone) using partial index `shopkit_orders_paid_at`. */
export function countPaidOrdersFrom(sql: SqlStorage, fromDay: string): number {
  const start = dayStart(fromDay, getSetting(sql, 'shopkit.timezone'))
  return sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_orders WHERE paid_at IS NOT NULL AND paid_at >= ?', start).one().n
}

export function countPreview(sql: SqlStorage, fromDay?: string, now = Date.now()): CountPreview {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const from = fromDay && isValidDay(fromDay) ? fromDay : `${dayIn(now, timeZone).slice(0, 4)}-01-01`
  const orders = countPaidOrdersFrom(sql, from)
  const auto = getSetting(sql, 'shopkit.pointsUse') === 'balance' && getSetting(sql, 'shopkit.pointsAutoBalance')
  const dailyLimit = countDailyLimit(sql)
  return {
    from,
    orders,
    estimatedRowsWritten: orders * (auto ? COUNT_EST_ROWS_PER_ORDER_AUTO : COUNT_EST_ROWS_PER_ORDER),
    dailyLimit,
    estimatedDays: orders === 0 ? 0 : Math.ceil(orders / dailyLimit),
  }
}

/** Next time (ms) the alarm should wake for points (jobs, ready_at, or closing), or null when nothing is scheduled. */
export function pointsDue(sql: SqlStorage, now = Date.now()): number | null {
  const jobs = sql.exec<{ kind: string; next_at: number | null }>("SELECT kind, next_at FROM shopkit_settle_jobs WHERE kind <> 'count_stopped'").toArray()
  const candidates: number[] = []
  for (const job of jobs) {
    if (job.kind === 'count') candidates.push(job.next_at ?? now)
    else return now
  }
  const ready = sql.exec<{ at: number | null }>(
    'SELECT min(ready_at) AS at FROM shopkit_turnover WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL',
  ).one().at
  const closingDay = sql.exec<{ day: string | null }>(
    'SELECT min(usable_until) AS day FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL',
  ).one().day
  const closing = closingDay === null ? null : dayStart(addDays(closingDay, 1), getSetting(sql, 'shopkit.timezone'))
  const expiring = pointsExpiringDue(sql, now)
  if (ready !== null) candidates.push(ready)
  if (closing !== null) candidates.push(closing)
  if (expiring !== null) candidates.push(expiring)
  return candidates.length ? Math.min(...candidates) : null
}

/** Runs one batch (up to 200 items per work kind) inside the alarm's write lock. */
export function runPointsAlarm(sql: SqlStorage, now = Date.now()): void {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)

  // 1. Paced count job (switching points on with a start date): 200/step, 1 min apart, max 8,000/day.
  const countJob = sql.exec<{ from_day: string; after_id: number; next_at: number | null; day: string | null; done_today: number; done_total: number; total: number | null }>(
    "SELECT from_day, after_id, next_at, day, done_today, done_total, total FROM shopkit_settle_jobs WHERE kind = 'count'",
  ).toArray()[0]
  if (countJob && (countJob.next_at === null || countJob.next_at <= now)) {
    const dailyLimit = countDailyLimit(sql)
    const doneToday = countJob.day === today ? countJob.done_today : 0
    const remainingToday = dailyLimit - doneToday
    if (remainingToday <= 0) {
      const tomorrow = dayStart(addDays(today, 1), timeZone)
      sql.exec("UPDATE shopkit_settle_jobs SET next_at = ? WHERE kind = 'count'", tomorrow)
    } else {
      const limit = Math.min(BATCH, remainingToday)
      const start = dayStart(countJob.from_day, timeZone)
      const rows = sql.exec<{ id: number }>(
        'SELECT id FROM shopkit_orders WHERE paid_at IS NOT NULL AND paid_at >= ? AND id > ? ORDER BY id ASC LIMIT ?',
        start, countJob.after_id, limit,
      ).toArray()
      for (const r of rows) settleOrder(sql, r.id, now, { countFrom: countJob.from_day })
      if (rows.length < limit) {
        sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'count'")
      } else {
        const nextDoneToday = doneToday + rows.length
        const nextDoneTotal = countJob.done_total + rows.length
        const nextAt = nextDoneToday >= dailyLimit
          ? dayStart(addDays(today, 1), timeZone)
          : now + COUNT_STEP_MS
        sql.exec(
          "UPDATE shopkit_settle_jobs SET after_id = ?, day = ?, done_today = ?, done_total = ?, next_at = ? WHERE kind = 'count'",
          rows.at(-1)!.id, today, nextDoneToday, nextDoneTotal, nextAt,
        )
      }
    }
  }

  // 2. Batched ready job (arrivalDays, waitDays, or pointsWhen changed).
  const readyJob = sql.exec<{ after_id: number }>(
    "SELECT after_id FROM shopkit_settle_jobs WHERE kind = 'ready'",
  ).toArray()[0]
  if (readyJob) {
    const rows = sql.exec<{ order_id: number }>(
      'SELECT order_id FROM shopkit_turnover WHERE ready = 0 AND order_id > ? ORDER BY order_id ASC LIMIT ?',
      readyJob.after_id, BATCH,
    ).toArray()
    for (const r of rows) settleOrder(sql, r.order_id, now)
    if (rows.length < BATCH) sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'ready'")
    else sql.exec("UPDATE shopkit_settle_jobs SET after_id = ? WHERE kind = 'ready'", rows.at(-1)!.order_id)
  }

  // 2b. Batched rate job (rate changed on an empty open period: settle customers who already have ready rows).
  const rateJob = sql.exec<{ from_day: string; after_id: number }>(
    "SELECT from_day, after_id FROM shopkit_settle_jobs WHERE kind = 'rate'",
  ).toArray()[0]
  if (rateJob) {
    const periodId = Number(rateJob.from_day)
    const rows = sql.exec<{ customer_id: number }>(
      `SELECT DISTINCT customer_id FROM shopkit_turnover
       WHERE period_id = ? AND earns = 1 AND ready = 1 AND customer_id IS NOT NULL AND customer_id > ?
       ORDER BY customer_id ASC LIMIT ?`,
      periodId, rateJob.after_id, BATCH,
    ).toArray()
    for (const r of rows) settlePoints(sql, r.customer_id, periodId, null, now)
    if (rows.length < BATCH) sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'rate'")
    else sql.exec("UPDATE shopkit_settle_jobs SET after_id = ? WHERE kind = 'rate'", rows.at(-1)!.customer_id)
  }

  // 3. Earning turnover rows whose ready_at has arrived (uses partial index).
  const dueReady = sql.exec<{ order_id: number }>(
    `SELECT order_id FROM shopkit_turnover
     WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL AND ready_at <= ?
     ORDER BY ready_at ASC, order_id ASC LIMIT ?`,
    now, BATCH,
  ).toArray()
  for (const r of dueReady) settleOrder(sql, r.order_id, now)

  // 4. Period closings past usable_until (day after usable_until; up to 200 customers per period).
  const duePeriods = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL AND usable_until < ? ORDER BY usable_until ASC, id ASC',
    today,
  ).toArray()
  for (const period of duePeriods) {
    const customers = sql.exec<{ customer_id: number }>(
      `SELECT customer_id FROM (
         SELECT customer_id FROM shopkit_turnover
         WHERE period_id = ? AND earns = 1 AND ready = 0 AND customer_id IS NOT NULL
         UNION
         SELECT last.customer_id FROM (
           SELECT customer_id, max(id) AS last_id FROM shopkit_point_entries
           WHERE period_id = ? AND customer_id IS NOT NULL GROUP BY customer_id
         ) last JOIN shopkit_point_entries e ON e.id = last.last_id WHERE e.after != 0
       ) ORDER BY customer_id ASC LIMIT ?`,
      period.id, period.id, BATCH,
    ).toArray()
    for (const c of customers) closeCustomerPeriod(sql, c.customer_id, period, now)
    if (customers.length < BATCH) {
      sql.exec('UPDATE shopkit_point_periods SET closed_at = ? WHERE id = ?', now, period.id)
    }
  }

  // 5. Poin Akan Hangus notices (50 per step, once per customer and period, never past closing).
  sendPointsExpiringNotices(sql, now)
}

export function pointSettings(sql: SqlStorage, now = Date.now()): PointSettingsView {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const current = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE first_day <= ? AND (last_day IS NULL OR last_day >= ?) ORDER BY id DESC LIMIT 1',
    today, today,
  ).toArray()[0] ?? null
  return {
    enabled: getSetting(sql, 'shopkit.points'),
    today,
    timeZone,
    from: getSetting(sql, 'shopkit.pointsFrom'),
    for: parsePointsFor(getSetting(sql, 'shopkit.pointsFor')),
    per: getSetting(sql, 'shopkit.pointsPer'),
    when: getSetting(sql, 'shopkit.pointsWhen') as PointsWhen,
    yearly: getSetting(sql, 'shopkit.pointsYearly'),
    until: getSetting(sql, 'shopkit.pointsUntil') || '01-31',
    arrivalDays: getSetting(sql, 'shopkit.arrivalDays'),
    waitDays: getSetting(sql, 'shopkit.waitDays'),
    use: (getSetting(sql, 'shopkit.pointsUse') || 'rewards') as PointsUse,
    pointValue: getSetting(sql, 'shopkit.pointsValue') || 1_000,
    autoBalance: !!getSetting(sql, 'shopkit.pointsAutoBalance'),
    balanceEnabled: !!getSetting(sql, 'shopkit.balance'),
    period: current ? {
      id: current.id,
      firstDay: current.first_day,
      lastDay: current.last_day,
      usableUntil: current.usable_until,
      rupiahPerPoint: current.rupiah_per_point,
      hasEntries: periodHasEntries(sql, current.id),
    } : null,
    busy: sql.exec("SELECT 1 FROM shopkit_settle_jobs WHERE kind <> 'count_stopped' LIMIT 1").toArray().length > 0,
    countJob: (() => {
      const row = sql.exec<{ from_day: string; done_total: number; total: number | null; day: string | null; done_today: number; next_at: number | null }>(
        "SELECT from_day, done_total, total, day, done_today, next_at FROM shopkit_settle_jobs WHERE kind = 'count'",
      ).toArray()[0]
      if (!row) return null
      return {
        fromDay: row.from_day,
        doneTotal: row.done_total,
        total: row.total,
        doneToday: row.day === today ? row.done_today : 0,
        dailyLimit: countDailyLimit(sql),
        nextAt: row.next_at,
      }
    })(),
    countStopped: (() => {
      const row = sql.exec<{ from_day: string; done_total: number; total: number | null }>(
        "SELECT from_day, done_total, total FROM shopkit_settle_jobs WHERE kind = 'count_stopped'",
      ).toArray()[0]
      return row ? { fromDay: row.from_day, doneTotal: row.done_total, total: row.total } : null
    })(),
  }
}

type SavePointInput = {
  enabled: boolean
  from: string
  for: PointsFor
  per: number
  when: PointsWhen
  yearly: boolean
  until: string
  arrivalDays: number
  waitDays: number
  use: PointsUse
  pointValue: number
  autoBalance: boolean
}

type PointDefaults = { use: PointsUse; pointValue: number; autoBalance: boolean; balanceOn: boolean }

function validatePointInput(value: unknown, today: string, prevFrom: string, defaults: PointDefaults): { value: SavePointInput } | { errors: Record<string, string> } {
  if (!value || typeof value !== 'object') return { errors: { form: 'Data tidak valid.' } }
  const v = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const enabled = v.enabled === true
  const from = typeof v.from === 'string' ? v.from.trim() : ''
  const yearStart = `${today.slice(0, 4)}-01-01`
  if (from && !isValidDay(from)) errors.from = 'Tanggal mulai tidak valid.'
  else if (from && from !== today && from !== yearStart && from !== prevFrom) {
    errors.from = 'Pilih hari ini atau 1 Januari tahun ini.'
  }
  if (enabled && !from) errors.from = 'Pilih tanggal mulai hitung belanja.'
  const per = v.per
  if (typeof per !== 'number' || !Number.isInteger(per) || per < 1_000 || per > 100_000_000) {
    errors.per = 'Belanja per poin harus Rp1.000 sampai Rp100.000.000.'
  }
  const when = v.when
  if (when !== 'arrived' && when !== 'paid') errors.when = 'Pilih kapan poin bisa dipakai.'
  const yearly = v.yearly === true
  const until = typeof v.until === 'string' ? v.until.trim() : '01-31'
  if (!isValidUntil(until)) errors.until = 'Tanggal berlaku sampai harus antara 01-01 dan 03-31.'
  const arrivalDays = v.arrivalDays
  if (typeof arrivalDays !== 'number' || !Number.isInteger(arrivalDays) || arrivalDays < 3 || arrivalDays > 60) {
    errors.arrivalDays = 'Anggap sampai setelah harus 3 sampai 60 hari.'
  }
  const waitDays = v.waitDays
  if (typeof waitDays !== 'number' || !Number.isInteger(waitDays) || waitDays < 0 || waitDays > 60) {
    errors.waitDays = 'Masa tunggu harus 0 sampai 60 hari.'
  }
  let pointsFor: PointsFor = 'all'
  if (v.for === 'all') pointsFor = 'all'
  else if (Array.isArray(v.for)) {
    const clean = v.for.filter((x): x is 'none' | number => x === 'none' || (typeof x === 'number' && Number.isInteger(x) && x > 0))
    if (!clean.length) errors.for = 'Pilih minimal satu grup atau pelanggan tanpa grup.'
    pointsFor = [...new Set(clean)]
  } else errors.for = 'Pilihan penerima poin tidak valid.'

  const rawUse = v.use === undefined ? defaults.use : v.use
  let use: PointsUse = defaults.use
  if (rawUse === 'rewards' || rawUse === 'balance' || rawUse === 'both') {
    use = rawUse
    if ((use === 'balance' || use === 'both') && use !== defaults.use && !defaults.balanceOn) {
      errors.use = 'Aktifkan Apps > Saldo Pelanggan dulu sebelum memakai poin untuk saldo.'
    }
  } else errors.use = 'Pilihan penggunaan poin tidak valid.'

  const pointValue = v.pointValue === undefined ? defaults.pointValue : v.pointValue
  if (typeof pointValue !== 'number' || !Number.isInteger(pointValue) || pointValue < 1 || pointValue > 1_000_000) {
    errors.pointValue = 'Nilai 1 poin harus Rp1 sampai Rp1.000.000.'
  }
  const rawAuto = v.autoBalance === undefined ? defaults.autoBalance : v.autoBalance === true
  const autoBalance = use === 'balance' ? rawAuto : false
  if (autoBalance && !defaults.autoBalance && !defaults.balanceOn) {
    errors.autoBalance = 'Aktifkan Apps > Saldo Pelanggan dulu sebelum mengaktifkan Langsung jadi saldo.'
  }

  if (Object.keys(errors).length) return { errors }
  return { value: { enabled, from, for: pointsFor, per: per as number, when: when as PointsWhen, yearly, until, arrivalDays: arrivalDays as number, waitDays: waitDays as number, use, pointValue: pointValue as number, autoBalance } }
}

/** Saves point settings inside a transaction and schedules `count` / `ready` jobs when needed. */
export function savePointSettings(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, actorId: number, raw: unknown, now = Date.now(), origin = ''): { ok: true } | { errors: Record<string, string> } {
  const { sql } = storage
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const prevFrom = getSetting(sql, 'shopkit.pointsFrom')
  const parsed = validatePointInput(raw, today, prevFrom, {
    use: (getSetting(sql, 'shopkit.pointsUse') || 'rewards') as PointsUse,
    pointValue: getSetting(sql, 'shopkit.pointsValue') || 1_000,
    autoBalance: !!getSetting(sql, 'shopkit.pointsAutoBalance'),
    balanceOn: !!getSetting(sql, 'shopkit.balance'),
  })
  if ('errors' in parsed) return parsed
  const input = parsed.value

  // Check only periods that this save actually changes (empty running period and empty future periods that have not begun).
  // A period with entries keeps its own usable_until and rate (SPEC line 828).
  const editablePeriods = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND (first_day > ? OR (first_day <= ? AND (last_day IS NULL OR last_day >= ?))) ORDER BY first_day ASC, id ASC',
    today, today, today,
  ).toArray().filter((p) => !periodHasEntries(sql, p.id))

  if (input.yearly) {
    for (const p of editablePeriods) {
      const targetUntil = `${Number(p.first_day.slice(0, 4)) + 1}-${input.until}`
      const conflict = sql.exec<{ name: string; last_day: string }>(
        'SELECT name, last_day FROM shopkit_reward_windows WHERE period_id = ? AND last_day > ? LIMIT 1',
        p.id, targetUntil,
      ).toArray()[0]
      if (conflict) {
        return { errors: { until: `Berlaku sampai tidak boleh sebelum akhir jadwal "${conflict.name}" (${conflict.last_day}).` } }
      }
    }
  } else {
    // Switching to "tidak hangus": keep at most one open-ended empty period without overlapping future periods.
    const emptyRunning = editablePeriods.find((p) => p.first_day <= today)
    const emptyFuture = editablePeriods.filter((p) => p.first_day > today)
    if (emptyRunning && emptyFuture.length > 0) {
      const withWindows = emptyFuture.find((p) =>
        sql.exec('SELECT 1 FROM shopkit_reward_windows WHERE period_id = ? LIMIT 1', p.id).toArray().length > 0)
      if (withWindows) {
        return { errors: { yearly: 'Hapus jadwal tahun depan dulu sebelum pindah ke tidak hangus.' } }
      }
    }
  }

  storage.transactionSync(() => {
    const prevEnabled = getSetting(sql, 'shopkit.points')
    const prevPer = getSetting(sql, 'shopkit.pointsPer')
    const prevWhen = getSetting(sql, 'shopkit.pointsWhen')
    const prevYearly = getSetting(sql, 'shopkit.pointsYearly')
    const prevArrival = getSetting(sql, 'shopkit.arrivalDays')
    const prevWait = getSetting(sql, 'shopkit.waitDays')

    putSetting(sql, 'shopkit.points', input.enabled, actorId)
    if (origin.trim()) putSetting(sql, 'shopkit.pointsOrigin', origin.trim().slice(0, 200), actorId)
    if (input.from) putSetting(sql, 'shopkit.pointsFrom', input.from, actorId)
    putSetting(sql, 'shopkit.pointsFor', input.for === 'all' ? 'all' : JSON.stringify(input.for), actorId)
    putSetting(sql, 'shopkit.pointsPer', input.per, actorId)
    putSetting(sql, 'shopkit.pointsWhen', input.when, actorId)
    putSetting(sql, 'shopkit.pointsYearly', input.yearly, actorId)
    putSetting(sql, 'shopkit.pointsUntil', input.until, actorId)
    putSetting(sql, 'shopkit.arrivalDays', input.arrivalDays, actorId)
    putSetting(sql, 'shopkit.waitDays', input.waitDays, actorId)
    putSetting(sql, 'shopkit.pointsUse', input.use, actorId)
    putSetting(sql, 'shopkit.pointsValue', input.pointValue, actorId)
    putSetting(sql, 'shopkit.pointsAutoBalance', input.autoBalance, actorId)

    // Update running period only when it has no entries; otherwise non-expiring period ends today on rate/mode change.
    const current = sql.exec<PointPeriodRow>(
      'SELECT * FROM shopkit_point_periods WHERE first_day <= ? AND (last_day IS NULL OR last_day >= ?) ORDER BY id DESC LIMIT 1',
      today, today,
    ).toArray()[0]
    if (current && current.closed_at === null) {
      if (!periodHasEntries(sql, current.id)) {
        const year = current.first_day.slice(0, 4)
        const nextLast = input.yearly ? `${year}-12-31` : null
        const nextUntil = input.yearly ? `${Number(year) + 1}-${input.until}` : null
        if (!input.yearly) {
          // Empty future periods with no windows are removed so current can become open-ended without overlap.
          for (const fp of editablePeriods.filter((p) => p.first_day > today)) {
            sql.exec('DELETE FROM shopkit_point_periods WHERE id = ?', fp.id)
          }
        }
        sql.exec(
          'UPDATE shopkit_point_periods SET rupiah_per_point = ?, last_day = ?, usable_until = ? WHERE id = ?',
          input.per, nextLast, nextUntil, current.id,
        )
        // A new rate on an empty open period must also settle orders that are already ready
        // (including orders paid while points were on before a switch-off, per decision 19).
        if (input.per !== prevPer) {
          sql.exec(
            `INSERT INTO shopkit_settle_jobs (kind, from_day, after_id) VALUES ('rate', ?, 0)
             ON CONFLICT(kind) DO UPDATE SET from_day = excluded.from_day, after_id = 0`,
            String(current.id),
          )
        }
      } else if (current.last_day === null && (input.per !== prevPer || input.yearly !== prevYearly)) {
        // Decide by the period itself (only an open-ended period ends today), never by `prevYearly`.
        sql.exec('UPDATE shopkit_point_periods SET last_day = ? WHERE id = ?', today, current.id)
      }
    }

    // Also update empty future periods that have not begun yet so a pre-created window never freezes old settings (P1).
    const futureEmpty = editablePeriods.filter((p) => p.first_day > today)
    if (input.yearly) {
      for (const fp of futureEmpty) {
        const year = fp.first_day.slice(0, 4)
        sql.exec(
          'UPDATE shopkit_point_periods SET rupiah_per_point = ?, last_day = ?, usable_until = ? WHERE id = ?',
          input.per, `${year}-12-31`, `${Number(year) + 1}-${input.until}`, fp.id,
        )
      }
    } else if (!current || current.closed_at !== null || periodHasEntries(sql, current.id)) {
      // Running period stays yearly (has entries); earliest empty future period becomes the single open-ended period.
      const firstFuture = futureEmpty[0]
      if (firstFuture) {
        sql.exec(
          'UPDATE shopkit_point_periods SET rupiah_per_point = ?, last_day = NULL, usable_until = NULL WHERE id = ?',
          input.per, firstFuture.id,
        )
      }
    }

    // Switching off stops any running count job and records it as stopped so the screen can tell staff it did not finish (J1).
    if (!input.enabled) {
      const running = sql.exec<{ from_day: string; after_id: number; done_total: number; total: number | null }>(
        "SELECT from_day, after_id, done_total, total FROM shopkit_settle_jobs WHERE kind = 'count'",
      ).toArray()[0]
      if (running) {
        sql.exec(
          `INSERT INTO shopkit_settle_jobs (kind, from_day, after_id, next_at, day, done_today, done_total, total)
           VALUES ('count_stopped', ?, ?, NULL, NULL, 0, ?, ?)
           ON CONFLICT(kind) DO UPDATE SET from_day = excluded.from_day, after_id = excluded.after_id, done_total = excluded.done_total, total = excluded.total`,
          running.from_day, running.after_id, running.done_total, running.total,
        )
        sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'count'")
      }
    } else {
      // Switching on (or moving start date earlier while on) schedules the `count` job, including today's earlier orders.
      const shouldCount = !prevEnabled || (input.from && (!prevFrom || input.from < prevFrom))
      if (shouldCount && input.from) {
        sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'count_stopped'")
        const total = countPaidOrdersFrom(sql, input.from)
        sql.exec(
          `INSERT INTO shopkit_settle_jobs (kind, from_day, after_id, next_at, day, done_today, done_total, total)
           VALUES ('count', ?, 0, NULL, ?, 0, 0, ?)
           ON CONFLICT(kind) DO UPDATE SET
             from_day = CASE WHEN excluded.from_day < shopkit_settle_jobs.from_day THEN excluded.from_day ELSE shopkit_settle_jobs.from_day END,
             after_id = 0, next_at = NULL, done_total = 0, total = excluded.total`,
          input.from, today, total,
        )
      }
    }

    // Changing arrivalDays, waitDays, or pointsWhen re-settles waiting rows (ready = 0).
    if (input.arrivalDays !== prevArrival || input.waitDays !== prevWait || input.when !== prevWhen) {
      sql.exec(
        `INSERT INTO shopkit_settle_jobs (kind, from_day, after_id) VALUES ('ready', NULL, 0)
         ON CONFLICT(kind) DO UPDATE SET after_id = 0`,
      )
    }
  })
  return { ok: true }
}

/** Per-period summary (usable, balance, Tertunda) and paginated ledger history for one customer. */
export function customerPoints(sql: SqlStorage, customerCode: string, page = 1, now = Date.now()): CustomerPointsView | null {
  const customer = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', customerCode).toArray()[0]
  if (!customer) return null
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)

  const periodIdSet = new Set(sql.exec<{ period_id: number }>(
    `SELECT DISTINCT period_id FROM (
       SELECT period_id FROM shopkit_point_entries WHERE customer_id = ?
       UNION
       SELECT period_id FROM shopkit_turnover WHERE customer_id = ? AND earns = 1 AND period_id IS NOT NULL
     ) ORDER BY period_id ASC`,
    customer.id, customer.id,
  ).toArray().map((r) => r.period_id))

  // Always include the running period covering today (even if this customer has no entries/turnover in it yet).
  const runningRow = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND first_day <= ? AND (last_day IS NULL OR last_day >= ?) ORDER BY id DESC LIMIT 1',
    today, today,
  ).toArray()[0] ?? null
  if (runningRow) periodIdSet.add(runningRow.id)
  const periodIds = [...periodIdSet].sort((a, b) => a - b)

  const periods: CustomerPeriodPoints[] = []
  const usableBalances: number[] = []
  let totalBalance = 0
  let totalPending = 0

  for (const periodId of periodIds) {
    const p = periodOf(sql, periodId)
    if (!p) continue
    const balance = amountOf(sql, 'shopkit_point_entries', customer.id, periodId)
    const usableNow = isPeriodUsable(p, today)
    const isRunning = runningRow?.id === p.id
    const usable = usableNow ? Math.max(0, balance) : 0
    const sums = sql.exec<{ ready_net: number; all_net: number }>(
      `SELECT coalesce(sum(CASE WHEN ready = 1 THEN net ELSE 0 END), 0) AS ready_net,
              coalesce(sum(net), 0) AS all_net
       FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1`,
      customer.id, periodId,
    ).one()
    const target = Math.floor(sums.ready_net / p.rupiah_per_point)
    const pending = usableNow ? Math.max(0, Math.floor(sums.all_net / p.rupiah_per_point) - target) : 0
    const rem = sums.all_net % p.rupiah_per_point
    const nextPointIn = p.rupiah_per_point - rem

    periods.push({
      periodId: p.id,
      firstDay: p.first_day,
      lastDay: p.last_day,
      usableUntil: p.usable_until,
      rupiahPerPoint: p.rupiah_per_point,
      running: isRunning,
      closed: !usableNow,
      usable,
      balance,
      pending,
      nextPointIn,
    })
    if (usableNow) {
      usableBalances.push(balance)
      totalBalance += balance
      totalPending += pending
    } else if (isPeriodPastClosing(p, today) && balance < 0) {
      // Late alarm: a negative balance from an unclosed past period will carry into the open period (P6).
      usableBalances.push(balance)
      totalBalance += balance
    }
  }

  // If no running period row exists in the DB yet (e.g. January before the first order), project it without writing.
  if (!runningRow) {
    const yearly = getSetting(sql, 'shopkit.pointsYearly')
    const per = getSetting(sql, 'shopkit.pointsPer')
    const until = getSetting(sql, 'shopkit.pointsUntil') || '01-31'
    const year = today.slice(0, 4)
    const latestEnded = sql.exec<{ last_day: string | null }>(
      'SELECT last_day FROM shopkit_point_periods WHERE last_day IS NOT NULL AND last_day < ? ORDER BY last_day DESC LIMIT 1',
      today,
    ).toArray()[0]?.last_day ?? null
    const yearStart = `${year}-01-01`
    const firstDay = yearly
      ? (latestEnded && latestEnded >= yearStart ? addDays(latestEnded, 1) : yearStart)
      : (latestEnded ? addDays(latestEnded, 1) : today)
    periods.push({
      periodId: null,
      firstDay,
      lastDay: yearly ? `${year}-12-31` : null,
      usableUntil: yearly ? `${Number(year) + 1}-${until}` : null,
      rupiahPerPoint: per,
      running: true,
      closed: false,
      usable: 0,
      balance: 0,
      pending: 0,
      nextPointIn: per,
    })
  }
  const totalUsable = usablePointsOf(usableBalances)

  const safePage = Math.max(1, Math.floor(page))
  const total = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_entries WHERE customer_id = ?', customer.id).one().n
  const items = sql.exec<PointHistoryEntry>(
    `SELECT e.id, e.period_id AS periodId, e.delta, e.after, e.kind, e.balance_entry_id AS balanceEntryId, o.number AS orderNumber, e.reason, u.username AS actor, e.at
     FROM shopkit_point_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    customer.id, HISTORY_PAGE_SIZE, (safePage - 1) * HISTORY_PAGE_SIZE,
  ).toArray()

  return {
    periods,
    totals: { usable: totalUsable, balance: totalBalance, pending: totalPending },
    history: { items, total, page: safePage, pageSize: HISTORY_PAGE_SIZE },
  }
}

/** Total usable points a customer would lose on deletion (0 when points are off). */
export function customerPointsLost(sql: SqlStorage, customerId: number, now = Date.now()): number {
  if (!getSetting(sql, 'shopkit.points')) return 0
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const periods = sql.exec<PointPeriodRow>('SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL').toArray()
  const usable = periods.filter((p) => isPeriodUsable(p, today)).map((p) => amountOf(sql, 'shopkit_point_entries', customerId, p.id))
  return usablePointsOf(usable)
}

export type AdjustPointsInput = { customerCode: string; periodId: number | null; delta: number; seen: number; reason: string }

/** Staff Ubah Poin: plus or minus with reason (5–200 chars), max 1,000,000, optimistic `seen`, never below 0, rate-limited 10/15m per customer. */
export function adjustPoints(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  actorId: number,
  input: AdjustPointsInput,
  now = Date.now(),
): { ok: true; balance: number; periodId: number } | { status: 409 | 429; error: string } | { errors: Record<string, string> } | null {
  const { sql } = storage
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  const errors: Record<string, string> = {}
  if (reason.length < 5 || reason.length > 200) errors.reason = 'Isi alasan (5 sampai 200 karakter).'
  if (!Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > MAX_ADJUST) {
    errors.delta = 'Jumlah poin maksimal 1.000.000 (bukan 0).'
  }
  if (!Number.isInteger(input.seen)) errors.seen = 'Muat ulang halaman.'
  if (Object.keys(errors).length) return { errors }

  return storage.transactionSync(() => {
    const customer = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', input.customerCode).toArray()[0]
    if (!customer) return null
    const limited = reserveAttemptKeys(sql, [[`shopkit-points-adjust:${customer.id}`, ADJUST_LIMIT_PER_15M]])
    if (limited) return { status: 429 as const, error: limited.error }
    const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
    const period = input.periodId !== null ? periodOf(sql, input.periodId) : findOrCreatePeriod(sql, today)
    if (!period || !isPeriodUsable(period, today)) return { status: 409 as const, error: 'Periode poin ini sudah ditutup.' }
    const current = amountOf(sql, 'shopkit_point_entries', customer.id, period.id)
    if (current !== input.seen) return { status: 409 as const, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    if (input.delta < 0 && current + input.delta < 0) return { status: 409 as const, error: 'Poin tidak cukup.' }
    post(sql, 'shopkit_point_entries', {
      customerId: customer.id, periodId: period.id, delta: input.delta, kind: 'staff', reason, actorId, at: now, ...(input.delta < 0 ? { minAfter: 0 } : {}),
    })
    return { ok: true as const, balance: amountOf(sql, 'shopkit_point_entries', customer.id, period.id), periodId: period.id }
  })
}

export type ConvertPointsInput = { points: number; seen: number; seenPointValue: number; idempotencyKey?: string }
export type ConvertPointsResult =
  | { ok: true; points: number; pointValue: number; amount: number; balanceEntryId: number }
  | { status: 401 | 403 | 409 | 429; error: string }
  | { errors: Record<string, string> }

/**
 * Manual conversion of loyalty points into customer balance at `/akun/poin`.
 * Own customer session only (TC-52), same rate limit as redeeming (10/15m), idempotent via `idempotencyKey`,
 * deducts from positive open periods soonest-ending first, and writes balance strictly via `postBalance`.
 */
export function convertPoints(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  sessionHash: string | null,
  input: ConvertPointsInput,
  _clientKey: string,
  now = Date.now(),
): ConvertPointsResult {
  const { sql } = storage
  return storage.transactionSync((): ConvertPointsResult => {
    const session = customerSessionOf(sql, sessionHash, now)
    if (!session) return { status: 401 as const, error: 'Silakan masuk ke akun pelanggan.' }
    if (session.isStaff) return { status: 403 as const, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
    if (!getSetting(sql, 'shopkit.points')) return { status: 409 as const, error: 'Program poin sedang nonaktif.' }
    const use = (getSetting(sql, 'shopkit.pointsUse') || 'rewards') as PointsUse
    if (use !== 'balance' && use !== 'both') return { status: 409 as const, error: 'Penukaran poin ke saldo sedang tidak aktif.' }
    if (!getSetting(sql, 'shopkit.balance')) return { status: 409 as const, error: 'Saldo Pelanggan sedang nonaktif.' }

    const customer = sql.exec<{ type: string }>('SELECT type FROM shopkit_customers WHERE id = ?', session.customerId).toArray()[0]
    if (!customer || customer.type !== 'login') return { status: 403 as const, error: 'Hanya akun pelanggan yang bisa mengubah poin menjadi saldo.' }

    const idemKey = typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim() ? input.idempotencyKey.trim().slice(0, 80) : null
    if (idemKey) {
      const prior = sql.exec<{ points: number; point_value: number; amount: number; balance_entry_id: number }>(
        'SELECT points, point_value, amount, balance_entry_id FROM shopkit_point_conversions WHERE customer_id = ? AND idempotency_key = ?',
        session.customerId, idemKey,
      ).toArray()[0]
      if (prior) {
        return { ok: true as const, points: prior.points, pointValue: prior.point_value, amount: prior.amount, balanceEntryId: prior.balance_entry_id }
      }
    }

    const limited = reserveAttemptKeys(sql, [[`shopkit-redeem:${session.customerId}`, ADJUST_LIMIT_PER_15M]])
    if (limited) return { status: 429 as const, error: limited.error }

    if (!Number.isInteger(input.points) || input.points < 1) return { errors: { points: 'Jumlah poin harus bilangan bulat minimal 1.' } }
    if (input.points > MAX_ADJUST) return { errors: { points: 'Jumlah maksimal 1.000.000 poin sekali ubah.' } }

    const pointValue = getSetting(sql, 'shopkit.pointsValue') || 1_000
    if (input.seenPointValue !== pointValue) {
      return { status: 409 as const, error: `Nilai 1 poin baru saja berubah menjadi Rp${formatNumber(pointValue)}.` }
    }

    closePastPeriodsForCustomer(sql, session.customerId, now)
    const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
    const open = sql.exec<PointPeriodRow>(
      'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND (usable_until IS NULL OR usable_until >= ?) ORDER BY CASE WHEN usable_until IS NULL THEN 1 ELSE 0 END ASC, usable_until ASC, id ASC',
      today,
    ).toArray().map((period) => ({ period, balance: amountOf(sql, 'shopkit_point_entries', session.customerId, period.id) }))
    const usableTotal = usablePointsOf(open.map((x) => x.balance))
    if (input.seen !== usableTotal) {
      return { status: 409 as const, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    if (input.points > usableTotal) {
      return { status: 409 as const, error: 'Poinmu belum cukup.' }
    }

    const amount = input.points * pointValue
    const balEntry = postBalance(sql, {
      customerId: session.customerId,
      delta: amount,
      kind: 'point_convert',
      reason: `Tukar ${formatNumber(input.points)} poin`,
      actorId: null,
      at: now,
    })
    sql.exec(
      `INSERT INTO shopkit_point_conversions (customer_id, idempotency_key, points, point_value, amount, balance_entry_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      session.customerId, idemKey ?? `manual-${balEntry.id}`, input.points, pointValue, amount, balEntry.id, now,
    )

    let remaining = input.points
    for (const { period, balance } of open) {
      if (remaining <= 0) break
      if (balance <= 0) continue
      const take = Math.min(remaining, balance)
      post(sql, 'shopkit_point_entries', {
        customerId: session.customerId,
        periodId: period.id,
        delta: -take,
        kind: 'redeem',
        balanceEntryId: balEntry.id,
        reason: 'Diubah jadi saldo',
        actorId: null,
        at: now,
        minAfter: 0,
      })
      remaining -= take
    }
    if (remaining !== 0) throw new Error('Point conversion allocation mismatch')

    return { ok: true as const, points: input.points, pointValue, amount, balanceEntryId: balEntry.id }
  })
}
