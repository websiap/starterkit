// Paket B Stage 1: Rewards, windows, redemptions, privacy, and Poin Akan Hangus notices (Durable Object only).
// Points and stock are taken synchronously inside one transaction with ledger.ts as the sole writer.
import { isAddress } from '@/features/mail/contract'
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting, putSetting } from '@/features/settings/server'
import { dateLabel, formatNumber } from './format'
import { amountOf, post } from './ledger'
import { queueCustomerMail, queuePointsMail, sendsEmail } from './notifications'
import { canCustomerEarnPoints, closePastPeriodsForCustomer, findOrCreatePeriod, isPeriodPastClosing, isPeriodUsable, periodOf, usablePointsOf, type PointPeriodRow, type PointsWhen } from './points'
import { cleanBankNumber, expiringRedeemNote, parseRewardPayload, rewardAvailability, type PointsUse, type RewardAvailability } from './points-contract'
import { unusedMedia } from './products'
import { addDays, dayIn, dayStart } from './report'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const DAY = /^\d{4}-\d{2}-\d{2}$/
const EXPIRING_BATCH = 50
const EXPIRING_DAYS = 30
const REDEEM_LIMIT_PER_15M = 10
const REDEMPTION_PAGE_SIZE = 20

export type RewardRequires = 'none' | 'bank' | 'address'
export type RewardScheduleMode = 'always' | 'windows'
export type RedemptionStatus = 'waiting' | 'approved' | 'done' | 'rejected' | 'cancelled'

/** Statuses from which staff may reject a redemption (SPEC decision 20). */
export const REJECTABLE_STATUSES: readonly RedemptionStatus[] = ['waiting', 'approved']
/** Window and yearly caps count requests, not qty (SPEC decision 21). */
export const LIMIT_COUNT_SQL = 'count(*)'

export type RewardRow = {
  id: number
  name: string
  points: number
  description: string
  image: string | null
  stock: number | null
  visible: number
  position: number
  requires: RewardRequires
  created_at: number
  updated_at: number
}

export type RewardInput = {
  name: string
  points: number
  description: string
  image: string | null
  stock: number | null
  visible: boolean
  position: number
  requires: RewardRequires
}

export type RewardView = {
  id: number
  name: string
  points: number
  description: string
  image: string | null
  stock: number | null
  visible: boolean
  position: number
  requires: RewardRequires
  hasRequests: boolean
}

export type RewardWindowInput = {
  periodId: number | null
  year?: number
  name: string
  firstDay: string
  lastDay: string
  maxPerCustomer: number | null
}

export type RewardWindowView = {
  id: number
  periodId: number
  periodFirstDay: string
  periodLastDay: string | null
  periodUsableUntil: string | null
  name: string
  firstDay: string
  lastDay: string
  maxPerCustomer: number | null
  hasRequests: boolean
}

export type RedemptionAddress = {
  name: string
  phone: string
  district: string
  region: string
  address: string
  postalCode: string
}

export type RedemptionView = {
  id: number
  code: string
  customerCode: string | null
  customerName: string
  rewardId: number
  rewardName: string
  pointsEach: number
  qty: number
  pointsTotal: number
  voidedPoints: number
  windowId: number | null
  windowName: string | null
  limitYear: string
  status: RedemptionStatus
  requires: RewardRequires
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  address: RedemptionAddress | null
  note: string
  rejectReason: string
  createdAt: number
  updatedAt: number
  approvedAt: number | null
  doneAt: number | null
  rejectedAt: number | null
  cancelledAt: number | null
}

export type RedeemInput = {
  rewardId: number
  qty: number
  seen: number
  seenPoints?: number
  seenRequires?: RewardRequires
  idempotencyKey?: string
  bankName?: string
  bankNumber?: string
  bankOwner?: string
  addressId?: number
}

export type RedemptionAction =
  | { action: 'approve'; seenStatus?: RedemptionStatus }
  | { action: 'done'; note?: string; seenStatus?: RedemptionStatus }
  | { action: 'reject'; reason: string; seenStatus?: RedemptionStatus }

const isValidDay = (day: string) => DAY.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day
const validEmail = (email: string) => isAddress(email)

/** Shortens a bank account number for views without `point.redeem` (keeps last 4 digits only). */
export function maskBankNumber(value: string): string {
  const clean = value.trim()
  if (clean.length <= 4) return '••••'
  return `••••${clean.slice(-4)}`
}

function newRedemptionCode(sql: SqlStorage): string {
  for (;;) {
    const code = 'RD-' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!sql.exec('SELECT 1 FROM shopkit_redemptions WHERE code = ?', code).toArray().length) return code
  }
}

export function pointsOrigin(sql: SqlStorage): string | null {
  const saved = (getSetting(sql, 'shopkit.pointsOrigin') ?? '').trim()
  if (saved) return saved
  const fromOrder = sql.exec<{ origin: string | null }>(
    "SELECT origin FROM shopkit_orders WHERE origin IS NOT NULL AND origin <> '' ORDER BY id DESC LIMIT 1",
  ).toArray()[0]?.origin
  return fromOrder ? fromOrder.trim() : null
}

export function customerSessionOf(sql: SqlStorage, hash: string | null, now = Date.now()): { customerId: number; isStaff: boolean } | null {
  if (!hash) return null
  const row = sql.exec<{ customer_id: number; staff_id: number | null }>(
    'SELECT customer_id, staff_id FROM shopkit_customer_sessions WHERE hash = ? AND expires_at > ?',
    hash, now,
  ).toArray()[0]
  if (!row) return null
  return { customerId: row.customer_id, isStaff: row.staff_id !== null }
}

/** Usable periods for a customer ordered soonest-ending first (`usable_until ASC NULLS LAST, id ASC`). */
export function usablePeriodsOf(sql: SqlStorage, customerId: number, today: string): { period: PointPeriodRow; balance: number }[] {
  const rows = sql.exec<PointPeriodRow>(
    `SELECT * FROM shopkit_point_periods
     WHERE closed_at IS NULL AND (usable_until IS NULL OR usable_until >= ?)
     ORDER BY CASE WHEN usable_until IS NULL THEN 1 ELSE 0 END, usable_until ASC, id ASC`,
    today,
  ).toArray()
  return rows.map((period) => ({ period, balance: amountOf(sql, 'shopkit_point_entries', customerId, period.id) }))
}

function formatReward(sql: SqlStorage, r: RewardRow): RewardView {
  const hasRequests = sql.exec('SELECT 1 FROM shopkit_redemptions WHERE reward_id = ? LIMIT 1', r.id).toArray().length > 0
  return {
    id: r.id,
    name: r.name,
    points: r.points,
    description: r.description,
    image: r.image,
    stock: r.stock,
    visible: !!r.visible,
    position: r.position,
    requires: r.requires,
    hasRequests,
  }
}

export function listRewards(sql: SqlStorage): RewardView[] {
  return sql.exec<RewardRow>('SELECT * FROM shopkit_rewards ORDER BY position ASC, id ASC').toArray().map((r) => formatReward(sql, r))
}

export function saveReward(
  sql: SqlStorage,
  raw: unknown,
  id: number | null,
  now = Date.now(),
): { id: number; unusedImages: string[] } | { status: 409; error: string } | { errors: Record<string, string> } | null {
  const parsed = parseRewardPayload(raw, { requireSeenStock: false })
  if (!parsed) return { errors: { form: 'Data tidak valid.' } }
  if ('errors' in parsed) return parsed
  const v = parsed.value
  const name = v.name as string
  const points = v.points as number
  const description = v.description as string
  const image = v.image as string | null
  const stock = v.stock as number | null
  const visible = v.visible as boolean
  const requires = v.requires as RewardRequires

  if (id !== null) {
    const current = sql.exec<{ stock: number | null; image: string | null }>('SELECT stock, image FROM shopkit_rewards WHERE id = ?', id).toArray()[0]
    if (!current) return null
    // Guard against overwriting stock taken concurrently (P3): changing stock requires matching seenStock.
    const rawObj = raw as Record<string, unknown>
    const hasSeen = Object.hasOwn(rawObj, 'seenStock')
    const seenStock = rawObj.seenStock === undefined ? undefined : (rawObj.seenStock === null ? null : rawObj.seenStock)
    if (hasSeen && seenStock !== current.stock) {
      return { status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    if (!hasSeen && stock !== current.stock) {
      return { status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    // Position is managed exclusively by orderRewards so saving a reward never undoes a reorder (O1).
    sql.exec(
      `UPDATE shopkit_rewards SET name = ?, points = ?, description = ?, image = ?, stock = ?, visible = ?, requires = ?, updated_at = ? WHERE id = ?`,
      name, points, description, image, stock, visible ? 1 : 0, requires, now, id,
    )
    const dropped = current.image && current.image !== image ? unusedMedia(sql, [current.image]) : []
    return { id, unusedImages: dropped }
  }
  const inserted = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_rewards (name, points, description, image, stock, visible, position, requires, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM shopkit_rewards), ?, ?, ?) RETURNING id`,
    name, points, description, image, stock, visible ? 1 : 0, requires, now, now,
  ).one().id
  return { id: inserted, unusedImages: [] }
}

export function orderRewards(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  ids: number[],
  now = Date.now(),
): { ok: true } | { status: 409; error: string } | { errors: Record<string, string> } {
  const { sql } = storage
  return storage.transactionSync(() => {
    const existing = sql.exec<{ id: number }>('SELECT id FROM shopkit_rewards ORDER BY id ASC').toArray().map((r) => r.id)
    if (ids.length !== existing.length) {
      return { status: 409 as const, error: 'Daftar hadiah baru saja berubah. Muat ulang halaman.' }
    }
    const existingSet = new Set(existing)
    if (ids.some((id) => !existingSet.has(id))) {
      return { status: 409 as const, error: 'Daftar hadiah baru saja berubah. Muat ulang halaman.' }
    }
    ids.forEach((id, position) => {
      sql.exec('UPDATE shopkit_rewards SET position = ?, updated_at = ? WHERE id = ?', position, now, id)
    })
    return { ok: true as const }
  })
}

export function rewardSchedule(sql: SqlStorage): { mode: RewardScheduleMode; yearMax: number; windows: RewardWindowView[] } {
  return {
    mode: getSetting(sql, 'shopkit.rewardSchedule') as RewardScheduleMode,
    yearMax: getSetting(sql, 'shopkit.rewardYearMax'),
    windows: listRewardWindows(sql),
  }
}

export const redemptionsWaiting = (sql: SqlStorage): number =>
  sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_redemptions WHERE status = 'waiting'").one().n

export const hasAnyRedemption = (sql: SqlStorage): boolean =>
  sql.exec('SELECT 1 FROM shopkit_redemptions LIMIT 1').toArray().length > 0

export const hasOpenRedemption = (sql: SqlStorage): boolean =>
  sql.exec("SELECT 1 FROM shopkit_redemptions WHERE status IN ('waiting', 'approved') LIMIT 1").toArray().length > 0

export const pointsEnabled = (sql: SqlStorage): boolean => getSetting(sql, 'shopkit.points')
export const pointsUseSetting = (sql: SqlStorage): PointsUse => (getSetting(sql, 'shopkit.pointsUse') || 'rewards') as PointsUse

/** Deleting a reward someone asked for is refused; hide it instead. */
export function deleteReward(sql: SqlStorage, id: number): { ok: true; unusedImages: string[] } | { status: 409; error: string } | null {
  const row = sql.exec<{ image: string | null }>('SELECT image FROM shopkit_rewards WHERE id = ?', id).toArray()[0]
  if (!row) return null
  if (sql.exec('SELECT 1 FROM shopkit_redemptions WHERE reward_id = ? LIMIT 1', id).toArray().length > 0) {
    return { status: 409, error: 'Hadiah ini sudah pernah ditukar. Sembunyikan saja.' }
  }
  sql.exec('DELETE FROM shopkit_rewards WHERE id = ?', id)
  return { ok: true, unusedImages: row.image ? unusedMedia(sql, [row.image]) : [] }
}

export function saveRewardSchedule(
  sql: SqlStorage,
  raw: unknown,
  actorId = 1,
): { ok: true } | { errors: Record<string, string> } {
  if (!raw || typeof raw !== 'object') return { errors: { form: 'Data tidak valid.' } }
  const v = raw as Record<string, unknown>
  const errors: Record<string, string> = {}
  const mode = v.mode === 'windows' ? 'windows' : v.mode === 'always' ? 'always' : null
  if (!mode) errors.mode = 'Pilih jadwal penukaran.'
  const yearMax = v.yearMax === null || v.yearMax === undefined ? 0 : v.yearMax
  if (typeof yearMax !== 'number' || !Number.isInteger(yearMax) || yearMax < 0 || yearMax > 1000) {
    errors.yearMax = 'Maksimal per tahun harus 0 (tanpa batas) sampai 1000.'
  }
  if (Object.keys(errors).length) return { errors }
  putSetting(sql, 'shopkit.rewardSchedule', mode!, actorId)
  putSetting(sql, 'shopkit.rewardYearMax', yearMax as number, actorId)
  return { ok: true }
}

type WindowJoinRow = {
  id: number
  period_id: number
  first_day: string
  last_day: string
  name: string
  max_per_customer: number | null
  p_first: string
  p_last: string | null
  p_until: string | null
}

export function listRewardWindows(sql: SqlStorage, periodId?: number): RewardWindowView[] {
  const rows = periodId !== undefined
    ? sql.exec<WindowJoinRow>(
      `SELECT w.id, w.period_id, w.first_day, w.last_day, w.name, w.max_per_customer, p.first_day AS p_first, p.last_day AS p_last, p.usable_until AS p_until
       FROM shopkit_reward_windows w JOIN shopkit_point_periods p ON p.id = w.period_id
       WHERE w.period_id = ? ORDER BY w.first_day ASC, w.id ASC`,
      periodId,
    ).toArray()
    : sql.exec<WindowJoinRow>(
      `SELECT w.id, w.period_id, w.first_day, w.last_day, w.name, w.max_per_customer, p.first_day AS p_first, p.last_day AS p_last, p.usable_until AS p_until
       FROM shopkit_reward_windows w JOIN shopkit_point_periods p ON p.id = w.period_id
       ORDER BY w.first_day ASC, w.id ASC`,
    ).toArray()
  return rows.map((w) => ({
    id: w.id,
    periodId: w.period_id,
    periodFirstDay: w.p_first,
    periodLastDay: w.p_last,
    periodUsableUntil: w.p_until,
    name: w.name,
    firstDay: w.first_day,
    lastDay: w.last_day,
    maxPerCustomer: w.max_per_customer,
    hasRequests: sql.exec('SELECT 1 FROM shopkit_redemptions WHERE window_id = ? LIMIT 1', w.id).toArray().length > 0,
  }))
}

export function saveRewardWindow(
  sql: SqlStorage,
  raw: unknown,
  id: number | null,
  now = Date.now(),
): { id: number; periodId: number } | { errors: Record<string, string> } | null {
  if (!raw || typeof raw !== 'object') return { errors: { form: 'Data tidak valid.' } }
  const v = raw as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (!name || name.length > 80) errors.name = 'Isi nama jadwal (maks. 80 karakter).'
  const firstDay = typeof v.firstDay === 'string' ? v.firstDay.trim() : ''
  const lastDay = typeof v.lastDay === 'string' ? v.lastDay.trim() : ''
  if (!isValidDay(firstDay)) errors.firstDay = 'Tanggal mulai tidak valid.'
  if (!isValidDay(lastDay)) errors.lastDay = 'Tanggal akhir tidak valid.'
  if (isValidDay(firstDay) && isValidDay(lastDay) && lastDay < firstDay) errors.lastDay = 'Tanggal akhir tidak boleh sebelum tanggal mulai.'
  const maxPerCustomer = v.maxPerCustomer === null || v.maxPerCustomer === undefined ? null : v.maxPerCustomer
  if (maxPerCustomer !== null && (typeof maxPerCustomer !== 'number' || !Number.isInteger(maxPerCustomer) || maxPerCustomer < 1 || maxPerCustomer > 1000)) {
    errors.maxPerCustomer = 'Maksimal penukaran harus kosong atau minimal 1.'
  }
  if (Object.keys(errors).length) return { errors }

  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const currentYear = Number(today.slice(0, 4))
  const existingWindow = id !== null
    ? sql.exec<{ period_id: number; first_day: string; last_day: string }>('SELECT period_id, first_day, last_day FROM shopkit_reward_windows WHERE id = ?', id).toArray()[0] ?? null
    : null
  if (id !== null && !existingWindow) return null

  // Validate target period bounds BEFORE creating any period row (P1, P9).
  let existingPeriod: PointPeriodRow | null = null
  let targetYear: number | null = null
  if (typeof v.periodId === 'number' && Number.isInteger(v.periodId)) {
    existingPeriod = periodOf(sql, v.periodId)
    if (!existingPeriod) return { errors: { periodId: 'Periode poin tidak ditemukan.' } }
  } else {
    targetYear = typeof v.year === 'number' && Number.isInteger(v.year) ? v.year : currentYear
    if (id === null && targetYear !== currentYear && targetYear !== currentYear + 1) {
      return { errors: { year: 'Jadwal baru hanya bisa dibuat untuk tahun ini atau tahun depan.' } }
    }
    const dayInYear = `${targetYear}-01-01`
    existingPeriod = sql.exec<PointPeriodRow>(
      'SELECT * FROM shopkit_point_periods WHERE first_day <= ? AND (last_day IS NULL OR last_day >= ?) ORDER BY id DESC LIMIT 1',
      dayInYear, dayInYear,
    ).toArray()[0] ?? null
  }

  const yearly = getSetting(sql, 'shopkit.pointsYearly')
  const until = getSetting(sql, 'shopkit.pointsUntil') || '01-31'
  const projFirst = existingPeriod ? existingPeriod.first_day : (yearly ? `${targetYear}-01-01` : today)
  const projUntil = existingPeriod ? existingPeriod.usable_until : (yearly ? `${targetYear! + 1}-${until}` : null)

  if (existingPeriod && (existingPeriod.closed_at !== null || !isPeriodUsable(existingPeriod, today))) {
    return { errors: { periodId: 'Periode poin ini sudah ditutup.' } }
  }
  if (firstDay < projFirst) {
    return { errors: { firstDay: 'Tanggal mulai jadwal tidak boleh sebelum awal periode.' } }
  }
  if (projUntil !== null && lastDay > projUntil) {
    return { errors: { lastDay: `Tanggal akhir jadwal melewati batas Berlaku sampai (${dateLabel(projUntil)}).` } }
  }

  if (existingWindow) {
    const hasRequests = sql.exec('SELECT 1 FROM shopkit_redemptions WHERE window_id = ? LIMIT 1', id).toArray().length > 0
    if (hasRequests && existingPeriod && existingPeriod.id !== existingWindow.period_id) {
      return { errors: { periodId: 'Jadwal yang sudah punya penukaran tidak bisa dipindah ke periode lain.' } }
    }
  }

  // Overlap check against existing period windows BEFORE creating any new period.
  if (existingPeriod) {
    const overlap = sql.exec<{ name: string }>(
      `SELECT name FROM shopkit_reward_windows
       WHERE period_id = ? AND id IS NOT ? AND first_day <= ? AND last_day >= ? LIMIT 1`,
      existingPeriod.id, id, lastDay, firstDay,
    ).toArray()[0]
    if (overlap) {
      return { errors: { firstDay: `Jadwal bertabrakan dengan "${overlap.name}".` } }
    }
  }

  // All validation passed; now find or create the period safely.
  const period = existingPeriod ?? findOrCreatePeriod(sql, `${targetYear!}-01-01`)

  if (id !== null) {
    sql.exec(
      `UPDATE shopkit_reward_windows SET period_id = ?, name = ?, first_day = ?, last_day = ?, max_per_customer = ?, updated_at = ? WHERE id = ?`,
      period.id, name, firstDay, lastDay, maxPerCustomer as number | null, now, id,
    )
    return { id, periodId: period.id }
  }
  const inserted = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_reward_windows (period_id, name, first_day, last_day, max_per_customer, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    period.id, name, firstDay, lastDay, maxPerCustomer as number | null, now, now,
  ).one().id
  return { id: inserted, periodId: period.id }
}

/** Deleting a window that already has requests is refused so limit/audit history stays intact. */
export function deleteRewardWindow(sql: SqlStorage, id: number): { ok: true } | { status: 409; error: string } | null {
  const exists = sql.exec('SELECT 1 FROM shopkit_reward_windows WHERE id = ?', id).toArray().length > 0
  if (!exists) return null
  if (sql.exec('SELECT 1 FROM shopkit_redemptions WHERE window_id = ? LIMIT 1', id).toArray().length > 0) {
    return { status: 409, error: 'Jadwal ini sudah punya penukaran dan tidak bisa dihapus.' }
  }
  sql.exec('DELETE FROM shopkit_reward_windows WHERE id = ?', id)
  return { ok: true }
}

type RedemptionRow = {
  id: number
  code: string
  customer_id: number | null
  customer_code: string | null
  customer_name: string | null
  reward_id: number
  reward_name: string
  points_each: number
  qty: number
  points_total: number
  voided_points: number
  window_id: number | null
  window_name: string | null
  limit_year: string
  status: RedemptionStatus
  requires: RewardRequires
  bank_name: string | null
  bank_number: string | null
  bank_owner: string | null
  address_json: string | null
  note: string
  reject_reason: string
  created_at: number
  updated_at: number
  approved_at: number | null
  done_at: number | null
  rejected_at: number | null
  cancelled_at: number | null
}

function formatRedemption(row: RedemptionRow, full: boolean): RedemptionView {
  let address: RedemptionAddress | null = null
  if (full && row.address_json) {
    try { address = JSON.parse(row.address_json) as RedemptionAddress } catch { address = null }
  }
  return {
    id: row.id,
    code: row.code,
    customerCode: row.customer_code,
    customerName: (row.customer_name ?? '').trim(),
    rewardId: row.reward_id,
    rewardName: row.reward_name,
    pointsEach: row.points_each,
    qty: row.qty,
    pointsTotal: row.points_total,
    voidedPoints: row.voided_points,
    windowId: row.window_id,
    windowName: row.window_name,
    limitYear: row.limit_year,
    status: row.status,
    requires: row.requires,
    bankName: row.bank_name,
    bankNumber: row.bank_number ? (full ? row.bank_number : maskBankNumber(row.bank_number)) : null,
    bankOwner: full ? row.bank_owner : null,
    address: full ? address : null,
    note: row.note,
    rejectReason: row.reject_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    approvedAt: row.approved_at,
    doneAt: row.done_at,
    rejectedAt: row.rejected_at,
    cancelledAt: row.cancelled_at,
  }
}

const REDEMPTION_SELECT = `SELECT r.*, c.code AS customer_code,
  trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) AS customer_name,
  w.name AS window_name
  FROM shopkit_redemptions r
  LEFT JOIN shopkit_customers c ON c.id = r.customer_id
  LEFT JOIN shopkit_reward_windows w ON w.id = r.window_id`

/** List redemptions (always masked: never exposes full bank number, owner name, or address). Search excludes bank/address. */
export function listRedemptions(
  sql: SqlStorage,
  opts: { status?: RedemptionStatus; q?: string; page?: number; full?: boolean } = {},
): { items: RedemptionView[]; total: number; page: number; pageSize: number } {
  const safePage = Math.max(1, Math.floor(opts.page ?? 1))
  const wheres: string[] = []
  const args: SqlStorageValue[] = []
  if (opts.status) { wheres.push('r.status = ?'); args.push(opts.status) }
  const q = (opts.q ?? '').trim()
  if (q) {
    const like = `%${q}%`
    wheres.push("(r.code LIKE ? OR coalesce(c.code, '') LIKE ? OR coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '') LIKE ? OR r.reward_name LIKE ?)")
    args.push(like, like, like, like)
  }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : ''
  const countSql = q
    ? `SELECT count(*) AS n FROM shopkit_redemptions r LEFT JOIN shopkit_customers c ON c.id = r.customer_id ${where}`
    : `SELECT count(*) AS n FROM shopkit_redemptions r ${where}`
  const total = sql.exec<{ n: number }>(countSql, ...args).one().n
  const rows = sql.exec<RedemptionRow>(
    `${REDEMPTION_SELECT} ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    ...args, REDEMPTION_PAGE_SIZE, (safePage - 1) * REDEMPTION_PAGE_SIZE,
  ).toArray()
  return {
    items: rows.map((r) => formatRedemption(r, false)),
    total,
    page: safePage,
    pageSize: REDEMPTION_PAGE_SIZE,
  }
}

export function getRedemption(sql: SqlStorage, code: string, full = false): RedemptionView | null {
  const row = sql.exec<RedemptionRow>(`${REDEMPTION_SELECT} WHERE r.code = ?`, code).toArray()[0]
  return row ? formatRedemption(row, full) : null
}

/** Active window covering `today` (picking the soonest-ending open period when two overlap in January). */
function activeWindow(sql: SqlStorage, today: string): (WindowJoinRow & { period_id: number }) | null {
  return sql.exec<WindowJoinRow>(
    `SELECT w.id, w.period_id, w.first_day, w.last_day, w.name, w.max_per_customer, p.first_day AS p_first, p.last_day AS p_last, p.usable_until AS p_until
     FROM shopkit_reward_windows w JOIN shopkit_point_periods p ON p.id = w.period_id
     WHERE p.closed_at IS NULL AND (p.usable_until IS NULL OR p.usable_until >= ?)
       AND w.first_day <= ? AND w.last_day >= ?
     ORDER BY CASE WHEN p.usable_until IS NULL THEN 1 ELSE 0 END, p.usable_until ASC, w.id ASC LIMIT 1`,
    today, today, today,
  ).toArray()[0] ?? null
}

function nextWindow(sql: SqlStorage, today: string): WindowJoinRow | null {
  return sql.exec<WindowJoinRow>(
    `SELECT w.id, w.period_id, w.first_day, w.last_day, w.name, w.max_per_customer, p.first_day AS p_first, p.last_day AS p_last, p.usable_until AS p_until
     FROM shopkit_reward_windows w JOIN shopkit_point_periods p ON p.id = w.period_id
     WHERE p.closed_at IS NULL AND (p.usable_until IS NULL OR p.usable_until >= ?)
       AND w.first_day > ?
     ORDER BY w.first_day ASC, w.id ASC LIMIT 1`,
    today, today,
  ).toArray()[0] ?? null
}

function nextRedeemDayOf(sql: SqlStorage, customerId: number, today: string, mode: RewardScheduleMode, limitYear: string, yearMax: number): string | null {
  if (yearMax <= 0) return null
  if (mode === 'always') return `${Number(limitYear) + 1}-01-01`
  const later = sql.exec<{ first_day: string; p_first: string; p_until: string | null }>(
    `SELECT w.first_day, p.first_day AS p_first, p.usable_until AS p_until
     FROM shopkit_reward_windows w
     JOIN shopkit_point_periods p ON p.id = w.period_id
     WHERE p.closed_at IS NULL AND (p.usable_until IS NULL OR p.usable_until >= ?)
       AND w.first_day > ?
     ORDER BY w.first_day ASC, w.id ASC LIMIT 20`,
    today, today,
  ).toArray()
  const usedByYear = new Map<string, number>()
  for (const w of later) {
    const wYear = w.p_until !== null ? w.p_first.slice(0, 4) : (w.first_day > today ? w.first_day.slice(0, 4) : today.slice(0, 4))
    let used = usedByYear.get(wYear)
    if (used === undefined) {
      used = sql.exec<{ n: number }>(
        `SELECT coalesce(${LIMIT_COUNT_SQL}, 0) AS n FROM shopkit_redemptions
         WHERE customer_id = ? AND limit_year = ? AND status NOT IN ('rejected', 'cancelled')`,
        customerId, wYear,
      ).one().n
      usedByYear.set(wYear, used)
    }
    if (used < yearMax) return w.first_day
  }
  return null
}

/** Single source of truth for schedule window and yearly/window limit checks (used by storeRewards, redeemReward, and expiringNoteFor). */
function redemptionContext(sql: SqlStorage, customerId: number, today: string) {
  const mode = getSetting(sql, 'shopkit.rewardSchedule') as RewardScheduleMode
  const win = mode === 'windows' ? activeWindow(sql, today) : null
  const upcoming = mode === 'windows' && !win ? nextWindow(sql, today) : null
  const yearMax = getSetting(sql, 'shopkit.rewardYearMax')
  const target = win ?? upcoming
  const limitYear = target
    ? (target.p_until !== null ? target.p_first.slice(0, 4) : today.slice(0, 4))
    : today.slice(0, 4)
  const yearUsed = yearMax > 0
    ? sql.exec<{ n: number }>(
      `SELECT coalesce(${LIMIT_COUNT_SQL}, 0) AS n FROM shopkit_redemptions
       WHERE customer_id = ? AND limit_year = ? AND status NOT IN ('rejected', 'cancelled')`,
      customerId, limitYear,
    ).one().n
    : 0
  const windowUsed = win && win.max_per_customer !== null
    ? sql.exec<{ n: number }>(
      `SELECT coalesce(${LIMIT_COUNT_SQL}, 0) AS n FROM shopkit_redemptions
       WHERE customer_id = ? AND window_id = ? AND status NOT IN ('rejected', 'cancelled')`,
      customerId, win.id,
    ).one().n
    : 0
  return { mode, win, upcoming, yearMax, limitYear, yearUsed, windowUsed }
}

/** Cheap summary for `/akun`: null when points are off or not signed in (zero extra reads when off). */
export function pointsSummary(sql: SqlStorage, sessionHash: string | null, now = Date.now()): { usable: number; balance: number; pending: number; canEarn: boolean; use: PointsUse; balanceEnabled: boolean } | null {
  if (!getSetting(sql, 'shopkit.points')) return null
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const open = usablePeriodsOf(sql, session.customerId, today)
  const pastNegative = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL AND usable_until < ?',
    today,
  ).toArray().map((p) => Math.min(0, amountOf(sql, 'shopkit_point_entries', session.customerId, p.id)))
  const allBalances = [...open.map((x) => x.balance), ...pastNegative]
  const balance = allBalances.reduce((s, b) => s + b, 0)
  return { usable: usablePointsOf(allBalances), balance, pending: 0, canEarn: canCustomerEarnPoints(sql, session.customerId), use: pointsUseSetting(sql), balanceEnabled: !!getSetting(sql, 'shopkit.balance') }
}

export type StorePointsReward = {
  id: number
  name: string
  points: number
  description: string
  image: string | null
  stock: number | null
  requires: RewardRequires
  availability: RewardAvailability
}

export type StorePointsRequest = {
  code: string
  rewardName: string
  pointsEach: number
  qty: number
  pointsTotal: number
  voidedPoints: number
  windowName: string | null
  status: RedemptionStatus
  requires: RewardRequires
  bankName: string | null
  bankNumber: string | null
  bankOwner: string | null
  address: RedemptionAddress | null
  note: string
  rejectReason: string
  createdAt: number
  approvedAt: number | null
  doneAt: number | null
  rejectedAt: number | null
  cancelledAt: number | null
  canCancel: boolean
  cancelVoidsPoints: number
}

export type StorePointsView = {
  asStaff: boolean
  canEarn: boolean
  today: string
  use: PointsUse
  pointValue: number
  autoBalance: boolean
  balanceEnabled: boolean
  when: PointsWhen
  arrivalDays: number
  waitDays: number
  usable: number
  balance: number
  pending: number
  nextPointIn: number | null
  expiringSoon: { amount: number; usableUntil: string; redeemNote: string | null } | null
  periods: {
    firstDay: string
    lastDay: string | null
    usableUntil: string | null
    balance: number
    usable: number
    pending: number
    nextPointIn: number | null
    running: boolean
  }[]
  scheduleMode: RewardScheduleMode
  limitYear: string
  yearMax: number
  yearUsed: number
  yearLeft: number | null
  nextRedeemDay: string | null
  window: { name: string; firstDay: string; lastDay: string; maxPerCustomer: number | null; used: number; left: number | null } | null
  nextWindow: { name: string; firstDay: string; lastDay: string } | null
  rewards: StorePointsReward[]
  addresses: { id: number; name: string; phone: string; district: string; region: string; address: string; postalCode: string }[]
  requests: { items: StorePointsRequest[]; page: number; pageSize: number; hasMore: boolean }
  history: { items: { id: number; period: string; delta: number; after: number; kind: string; balanceEntryId: number | null; convertedAmount: number | null; orderNumber: string | null; reason: string; at: number }[]; page: number; pageSize: number; hasMore: boolean }
}

const STORE_PAGE_SIZE = 20

const shortPeriodName = (p: Pick<PointPeriodRow, 'first_day' | 'usable_until'>) =>
  p.usable_until === null ? `Sejak ${dateLabel(p.first_day)}` : `Periode ${p.first_day.slice(0, 4)}`

/**
 * Customer storefront summary for `/akun/poin` (returns null when points are off or not signed in).
 * Stays under 200 rows read for 200 entries, 100 orders, 50 requests, and 20 rewards:
 * no `hasRequests` scan, no customer join, batched window names, and LIMIT 21 instead of COUNT(*).
 */
export function storeRewards(
  sql: SqlStorage,
  sessionHash: string | null,
  now = Date.now(),
  opts: { page?: number; reqPage?: number } = {},
): StorePointsView | null {
  if (!getSetting(sql, 'shopkit.points')) return null
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const canEarn = canCustomerEarnPoints(sql, session.customerId)
  const when = getSetting(sql, 'shopkit.pointsWhen') as PointsWhen
  const arrivalDays = getSetting(sql, 'shopkit.arrivalDays')
  const waitDays = getSetting(sql, 'shopkit.waitDays')
  const open = usablePeriodsOf(sql, session.customerId, today)
  const pastNegativeRows = sql.exec<PointPeriodRow>(
    'SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL AND usable_until < ?',
    today,
  ).toArray()
  const pastNegBalances = pastNegativeRows.map((p) => Math.min(0, amountOf(sql, 'shopkit_point_entries', session.customerId, p.id)))
  const allBalances = [...open.map((x) => x.balance), ...pastNegBalances]
  const effectiveUsable = usablePointsOf(allBalances)
  const totalBalance = allBalances.reduce((s, b) => s + b, 0)

  const runningRow = open.find((x) => x.period.first_day <= today && (x.period.last_day === null || x.period.last_day >= today))?.period ?? null
  const defaultPer = getSetting(sql, 'shopkit.pointsPer')
  let totalPending = 0
  let runningNextPointIn: number | null = canEarn ? defaultPer : null
  const periodsView: StorePointsView['periods'] = []
  let expiringCandidate: { amount: number; usableUntil: string } | null = null

  for (const { period, balance } of open) {
    const sums = sql.exec<{ ready_net: number; all_net: number }>(
      `SELECT coalesce(sum(CASE WHEN ready = 1 THEN net ELSE 0 END), 0) AS ready_net,
              coalesce(sum(net), 0) AS all_net
       FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1`,
      session.customerId, period.id,
    ).one()
    const target = Math.floor(sums.ready_net / period.rupiah_per_point)
    const pending = Math.max(0, Math.floor(sums.all_net / period.rupiah_per_point) - target)
    const rem = sums.all_net % period.rupiah_per_point
    const nextPointIn = canEarn ? period.rupiah_per_point - rem : null
    const isRunning = runningRow?.id === period.id
    if (isRunning) runningNextPointIn = nextPointIn
    totalPending += pending
    if (balance !== 0 || pending > 0 || isRunning) {
      periodsView.push({
        firstDay: period.first_day,
        lastDay: period.last_day,
        usableUntil: period.usable_until,
        balance,
        usable: Math.max(0, balance),
        pending,
        nextPointIn,
        running: isRunning,
      })
    }
    if (!expiringCandidate && period.usable_until !== null && balance > 0 && effectiveUsable > 0) {
      const warnDay = addDays(period.usable_until, -EXPIRING_DAYS)
      if (today >= warnDay && today <= period.usable_until) {
        expiringCandidate = { amount: Math.min(balance, effectiveUsable), usableUntil: period.usable_until }
      }
    }
  }

  const use = pointsUseSetting(sql)
  const pointValue = getSetting(sql, 'shopkit.pointsValue') || 1_000
  const autoBalance = !!getSetting(sql, 'shopkit.pointsAutoBalance')
  const balanceEnabled = !!getSetting(sql, 'shopkit.balance')
  const { mode, win, upcoming, yearMax, limitYear, yearUsed, windowUsed } = redemptionContext(sql, session.customerId, today)
  const expiringSoon = expiringCandidate ? {
    ...expiringCandidate,
    redeemNote: use === 'balance'
      ? (balanceEnabled ? `Ubah menjadi saldo paling lambat ${dateLabel(expiringCandidate.usableUntil)}.` : null)
      : expiringNoteFor(sql, session.customerId, expiringCandidate.usableUntil, effectiveUsable, {
        mode, win, upcoming, yearMax, today, yearUsed, limitYear, windowUsed,
      }),
  } : null

  const rewardRows = sql.exec<RewardRow>('SELECT * FROM shopkit_rewards WHERE visible = 1 ORDER BY position ASC, id ASC').toArray()
  const rewards: StorePointsReward[] = rewardRows.map((r) => ({
    id: r.id,
    name: r.name,
    points: r.points,
    description: r.description,
    image: r.image,
    stock: r.stock,
    requires: r.requires,
    availability: rewardAvailability({
      scheduleMode: mode,
      window: win ? { maxPerCustomer: win.max_per_customer } : null,
      nextWindow: upcoming ? { firstDay: upcoming.first_day, lastDay: upcoming.last_day } : null,
      yearMax,
      yearUsed,
      limitYear,
      windowUsed,
      rewardPoints: r.points,
      rewardStock: r.stock,
      qty: 1,
      usable: effectiveUsable,
      balance: totalBalance,
    }),
  }))

  // Saved addresses are hidden from staff "Login Sebagai Pelanggan" sessions (P4 / TC-52).
  const full = !session.isStaff
  const addresses = full && rewardRows.some((r) => r.requires === 'address')
    ? sql.exec<{ id: number; name: string; phone: string; district: string; region: string; address: string; postalCode: string }>(
      `SELECT a.id, a.name, a.phone, a.district, coalesce(r.label, '') AS region, a.address, a.postal_code AS postalCode
       FROM shopkit_customer_addresses a LEFT JOIN shopkit_regions r ON r.code = a.district
       WHERE a.customer_id = ? ORDER BY a.position ASC, a.id ASC LIMIT 10`,
      session.customerId,
    ).toArray()
    : []

  // Paginated own requests (LIMIT 21, no customer join, batched window names).
  const reqPage = Math.max(1, Math.floor(opts.reqPage ?? 1))
  const reqRows = sql.exec<{
    id: number; code: string; reward_name: string; points_each: number; qty: number; points_total: number
    voided_points: number; window_id: number | null; status: RedemptionStatus; requires: RewardRequires
    bank_name: string | null; bank_number: string | null; bank_owner: string | null; address_json: string | null
    note: string; reject_reason: string; created_at: number; approved_at: number | null; done_at: number | null
    rejected_at: number | null; cancelled_at: number | null
  }>(
    `SELECT id, code, reward_name, points_each, qty, points_total, voided_points, window_id, status, requires,
            bank_name, bank_number, bank_owner, address_json, note, reject_reason,
            created_at, approved_at, done_at, rejected_at, cancelled_at
     FROM shopkit_redemptions WHERE customer_id = ?
     ORDER BY id DESC LIMIT ? OFFSET ?`,
    session.customerId, STORE_PAGE_SIZE + 1, (reqPage - 1) * STORE_PAGE_SIZE,
  ).toArray()
  const reqHasMore = reqRows.length > STORE_PAGE_SIZE
  const pageReqRows = reqRows.slice(0, STORE_PAGE_SIZE)

  const winIds = [...new Set(pageReqRows.map((r) => r.window_id).filter((id): id is number => id !== null))]
  const windowNames = new Map<number, string>()
  if (winIds.length > 0) {
    const placeholders = winIds.map(() => '?').join(', ')
    for (const w of sql.exec<{ id: number; name: string }>(`SELECT id, name FROM shopkit_reward_windows WHERE id IN (${placeholders})`, ...winIds).toArray()) {
      windowNames.set(w.id, w.name)
    }
  }

  const periodUsableMap = new Map<number, boolean>(open.map((x) => [x.period.id, true]))
  const requests: StorePointsRequest[] = pageReqRows.map((r) => {
    let address: RedemptionAddress | null = null
    if (full && r.address_json) {
      try { address = JSON.parse(r.address_json) as RedemptionAddress } catch { address = null }
    }
    let cancelVoidsPoints = 0
    if (r.status === 'waiting') {
      const shares = sql.exec<{ period_id: number; points: number }>(
        'SELECT period_id, points FROM shopkit_redemption_points WHERE redemption_id = ?', r.id,
      ).toArray()
      for (const s of shares) {
        if (!periodUsableMap.has(s.period_id)) {
          const p = periodOf(sql, s.period_id)
          const ok = !!p && isPeriodUsable(p, today)
          periodUsableMap.set(s.period_id, ok)
        }
        if (!periodUsableMap.get(s.period_id)) cancelVoidsPoints += s.points
      }
    }
    return {
      code: r.code,
      rewardName: r.reward_name,
      pointsEach: r.points_each,
      qty: r.qty,
      pointsTotal: r.points_total,
      voidedPoints: r.voided_points,
      windowName: r.window_id !== null ? windowNames.get(r.window_id) ?? null : null,
      status: r.status,
      requires: r.requires,
      bankName: r.bank_name,
      bankNumber: r.bank_number ? (full ? r.bank_number : maskBankNumber(r.bank_number)) : null,
      bankOwner: full ? r.bank_owner : null,
      address: full ? address : null,
      note: r.note,
      rejectReason: r.reject_reason,
      createdAt: r.created_at,
      approvedAt: r.approved_at,
      doneAt: r.done_at,
      rejectedAt: r.rejected_at,
      cancelledAt: r.cancelled_at,
      canCancel: full && r.status === 'waiting',
      cancelVoidsPoints,
    }
  })

  // Paginated history (LIMIT 21, NO users join so staff usernames never leak!).
  const histPage = Math.max(1, Math.floor(opts.page ?? 1))
  const histRows = sql.exec<{ id: number; period_id: number; delta: number; after: number; kind: string; balance_entry_id: number | null; converted_amount: number | null; order_id: number | null; reason: string; at: number }>(
    `SELECT e.id, e.period_id, e.delta, e.after, e.kind, e.balance_entry_id, b.delta AS converted_amount, e.order_id, e.reason, e.at
     FROM shopkit_point_entries e
     LEFT JOIN shopkit_balance_entries b ON b.id = e.balance_entry_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    session.customerId, STORE_PAGE_SIZE + 1, (histPage - 1) * STORE_PAGE_SIZE,
  ).toArray()
  const histHasMore = histRows.length > STORE_PAGE_SIZE
  const pageHistRows = histRows.slice(0, STORE_PAGE_SIZE)
  const orderIds = [...new Set(pageHistRows.map((h) => h.order_id).filter((id): id is number => id !== null))]
  const orderNumbers = new Map<number, string>()
  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(', ')
    for (const o of sql.exec<{ id: number; number: string }>(`SELECT id, number FROM shopkit_orders WHERE id IN (${placeholders})`, ...orderIds).toArray()) {
      orderNumbers.set(o.id, o.number)
    }
  }
  const periodIds = [...new Set(pageHistRows.map((h) => h.period_id))]
  const periodNames = new Map<number, string>()
  if (periodIds.length > 0) {
    const placeholders = periodIds.map(() => '?').join(', ')
    for (const p of sql.exec<{ id: number; first_day: string; usable_until: string | null }>(`SELECT id, first_day, usable_until FROM shopkit_point_periods WHERE id IN (${placeholders})`, ...periodIds).toArray()) {
      periodNames.set(p.id, shortPeriodName(p))
    }
  }

  return {
    asStaff: session.isStaff,
    canEarn,
    today,
    use,
    pointValue,
    autoBalance,
    balanceEnabled,
    when,
    arrivalDays,
    waitDays,
    usable: effectiveUsable,
    balance: totalBalance,
    pending: totalPending,
    nextPointIn: runningNextPointIn,
    expiringSoon,
    periods: periodsView,
    scheduleMode: mode,
    limitYear,
    yearMax,
    yearUsed,
    yearLeft: yearMax > 0 ? Math.max(0, yearMax - yearUsed) : null,
    nextRedeemDay: yearMax > 0 && yearUsed >= yearMax
      ? nextRedeemDayOf(sql, session.customerId, today, mode, limitYear, yearMax)
      : null,
    window: win ? {
      name: win.name,
      firstDay: win.first_day,
      lastDay: win.last_day,
      maxPerCustomer: win.max_per_customer,
      used: windowUsed,
      left: win.max_per_customer !== null ? Math.max(0, win.max_per_customer - windowUsed) : null,
    } : null,
    nextWindow: upcoming ? { name: upcoming.name, firstDay: upcoming.first_day, lastDay: upcoming.last_day } : null,
    rewards,
    addresses,
    requests: { items: requests, page: reqPage, pageSize: STORE_PAGE_SIZE, hasMore: reqHasMore },
    history: {
      items: pageHistRows.map((h) => ({
        id: h.id,
        period: periodNames.get(h.period_id) ?? '',
        delta: h.delta,
        after: h.after,
        kind: h.kind,
        balanceEntryId: h.balance_entry_id,
        convertedAmount: h.converted_amount,
        orderNumber: h.order_id !== null ? orderNumbers.get(h.order_id) ?? null : null,
        reason: h.reason,
        at: h.at,
      })),
      page: histPage,
      pageSize: STORE_PAGE_SIZE,
      hasMore: histHasMore,
    },
  }
}

export type RedeemResult =
  | { ok: true; code: string; status: RedemptionStatus; pointsTotal: number }
  | { status: 401 | 403 | 409 | 429; error: string }
  | { errors: Record<string, string> }
  | null

export function redeemReward(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  sessionHash: string | null,
  input: RedeemInput,
  _clientKey: string,
  origin = '',
  now = Date.now(),
): RedeemResult {
  const { sql } = storage
  return storage.transactionSync((): RedeemResult => {
    const session = customerSessionOf(sql, sessionHash, now)
    if (!session) return { status: 401 as const, error: 'Silakan masuk ke akun pelanggan.' }
    if (session.isStaff) return { status: 403 as const, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
    if (!getSetting(sql, 'shopkit.points')) return { status: 409 as const, error: 'Program poin sedang nonaktif.' }
    if (pointsUseSetting(sql) === 'balance') return { status: 409 as const, error: 'Poin saat ini hanya bisa diubah menjadi saldo.' }

    // Deduplicate double-click / retry BEFORE consuming rate limit, points, or stock.
    const idemKey = typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim() ? input.idempotencyKey.trim().slice(0, 80) : null
    if (idemKey) {
      const prior = sql.exec<{ code: string; status: RedemptionStatus; points_total: number }>(
        'SELECT code, status, points_total FROM shopkit_redemptions WHERE customer_id = ? AND idempotency_key = ?',
        session.customerId, idemKey,
      ).toArray()[0]
      if (prior) {
        return { ok: true as const, code: prior.code, status: prior.status, pointsTotal: prior.points_total }
      }
    }

    const limited = reserveAttemptKeys(sql, [[`shopkit-redeem:${session.customerId}`, REDEEM_LIMIT_PER_15M]])
    if (limited) return { status: 429 as const, error: limited.error }

    if (!Number.isInteger(input.qty) || input.qty < 1) {
      return { errors: { qty: 'Jumlah harus bilangan bulat minimal 1.' } }
    }
    if (input.qty > 1000) {
      return { errors: { qty: 'Jumlah maksimal 1.000 per penukaran.' } }
    }
    if (!Number.isInteger(input.seen)) {
      return { errors: { seen: 'Muat ulang halaman.' } }
    }

    const reward = sql.exec<RewardRow>('SELECT * FROM shopkit_rewards WHERE id = ? AND visible = 1', input.rewardId).toArray()[0]
    if (!reward) return { status: 409 as const, error: 'Hadiah tidak lagi tersedia.' }

    // R1: refuse silently taking more points or different required fields than what the customer confirmed.
    if (input.seenPoints !== undefined && input.seenPoints !== reward.points) {
      return { status: 409 as const, error: `Poin hadiah ini baru saja berubah menjadi ${formatNumber(reward.points)} poin.` }
    }
    if (input.seenRequires !== undefined && input.seenRequires !== reward.requires) {
      return { status: 409 as const, error: 'Data yang diminta hadiah ini baru saja berubah.' }
    }

    let bankName: string | null = null
    let bankNumber: string | null = null
    let bankOwner: string | null = null
    let addressJson: string | null = null
    if (reward.requires === 'bank') {
      const bn = typeof input.bankName === 'string' ? input.bankName.trim() : ''
      const rawNum = typeof input.bankNumber === 'string' ? input.bankNumber.trim() : ''
      const owner = typeof input.bankOwner === 'string' ? input.bankOwner.trim() : ''
      if (!bn || !rawNum || !owner) {
        return { errors: { bank: 'Isi bank, nomor rekening, dan nama pemiliknya.' } }
      }
      const digits = cleanBankNumber(rawNum)
      if (!digits) {
        return { errors: { bank: 'Nomor rekening harus 5 sampai 30 angka (boleh dipisah spasi, titik, atau tanda hubung).' } }
      }
      bankName = bn.slice(0, 80)
      bankNumber = digits
      bankOwner = owner.slice(0, 120)
    } else if (reward.requires === 'address') {
      if (typeof input.addressId !== 'number' || !Number.isInteger(input.addressId)) {
        return { errors: { addressId: 'Pilih alamat pengiriman.' } }
      }
      const addr = sql.exec<RedemptionAddress>(
        `SELECT a.name, a.phone, a.district, coalesce(r.label, '') AS region, a.address, a.postal_code AS postalCode
         FROM shopkit_customer_addresses a LEFT JOIN shopkit_regions r ON r.code = a.district
         WHERE a.id = ? AND a.customer_id = ?`,
        input.addressId, session.customerId,
      ).toArray()[0]
      if (!addr) return null // foreign or missing address answers like 404
      addressJson = JSON.stringify(addr)
    }

    const timeZone = getSetting(sql, 'shopkit.timezone')
    const today = dayIn(now, timeZone)
    const { mode, win, upcoming, yearMax, limitYear, yearUsed, windowUsed } = redemptionContext(sql, session.customerId, today)
    const windowId = win ? win.id : null

    // Late alarm: close this customer's past-closing periods first so a minus carries over before spending (P6).
    closePastPeriodsForCustomer(sql, session.customerId, now)

    const open = usablePeriodsOf(sql, session.customerId, today)
    const usableTotal = usablePointsOf(open.map((x) => x.balance))
    const signedBalance = open.reduce((s, x) => s + x.balance, 0)
    const avail = rewardAvailability({
      scheduleMode: mode,
      window: win ? { maxPerCustomer: win.max_per_customer } : null,
      nextWindow: upcoming ? { firstDay: upcoming.first_day, lastDay: upcoming.last_day } : null,
      yearMax,
      yearUsed,
      limitYear,
      windowUsed,
      rewardPoints: reward.points,
      rewardStock: reward.stock,
      qty: input.qty,
      usable: usableTotal,
      balance: signedBalance,
    })
    if (input.seen !== usableTotal && (avail.reason === null || avail.reason === 'out_of_stock' || avail.reason === 'insufficient_points')) {
      return { status: 409 as const, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    if (!avail.canRedeem) {
      return { status: 409 as const, error: avail.message! }
    }
    const pointsTotal = reward.points * input.qty

    // Reserve stock atomically inside the same transaction and remember whether stock was taken (P2).
    const stockTaken = reward.stock !== null ? input.qty : 0
    if (reward.stock !== null) {
      const updated = sql.exec('UPDATE shopkit_rewards SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ? RETURNING id', input.qty, now, reward.id, input.qty).toArray()
      if (!updated.length) {
        const leftNow = sql.exec<{ stock: number | null }>('SELECT stock FROM shopkit_rewards WHERE id = ?', reward.id).toArray()[0]?.stock ?? 0
        return { status: 409 as const, error: leftNow === 0 || leftNow === null ? 'Stok hadiah ini habis.' : `Stok tersisa ${formatNumber(leftNow)}.` }
      }
    }

    const code = newRedemptionCode(sql)
    const redemptionId = sql.exec<{ id: number }>(
      `INSERT INTO shopkit_redemptions (
         code, customer_id, reward_id, reward_name, points_each, qty, stock_taken, points_total, voided_points,
         window_id, limit_year, status, requires, bank_name, bank_number, bank_owner, address_json,
         idempotency_key, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      code, session.customerId, reward.id, reward.name, reward.points, input.qty, stockTaken, pointsTotal,
      windowId, limitYear, reward.requires, bankName, bankNumber, bankOwner, addressJson,
      idemKey, now, now,
    ).one().id

    // Deduct from positive usable periods, soonest-ending first.
    let remaining = pointsTotal
    for (const { period, balance } of open) {
      if (remaining <= 0) break
      if (balance <= 0) continue
      const take = Math.min(remaining, balance)
      post(sql, 'shopkit_point_entries', {
        customerId: session.customerId,
        periodId: period.id,
        delta: -take,
        kind: 'redeem',
        reason: `Penukaran ${code}`,
        actorId: null,
        at: now,
        minAfter: 0,
      })
      sql.exec('INSERT INTO shopkit_redemption_points (redemption_id, period_id, points) VALUES (?, ?, ?)', redemptionId, period.id, take)
      remaining -= take
    }
    if (remaining !== 0) throw new Error('Redemption allocation mismatch')

    const mailOrigin = origin || pointsOrigin(sql) || ''
    if (mailOrigin) {
      queuePointsMail(sql, 'staff_redemption_new', session.customerId, mailOrigin, {
        redemption_code: code,
        redemption_link: `${mailOrigin}/admin/customer/redemption?code=${encodeURIComponent(code)}`,
        reward_name: reward.name,
        reward_qty: formatNumber(input.qty),
        points_total: formatNumber(pointsTotal),
        points_link: `${mailOrigin}/akun/poin`,
      })
    }

    return { ok: true as const, code, status: 'waiting' as const, pointsTotal }
  })
}

function restoreStock(sql: SqlStorage, rewardId: number, stockTaken: number, now: number) {
  if (stockTaken <= 0) return
  sql.exec('UPDATE shopkit_rewards SET stock = stock + ?, updated_at = ? WHERE id = ? AND stock IS NOT NULL', stockTaken, now, rewardId)
}

export function cancelRedemption(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  sessionHash: string | null,
  code: string,
  now = Date.now(),
  seenVoidedPoints?: number,
): { ok: true; status: 'cancelled'; voidedPoints: number } | { status: 401 | 403 | 409; error: string; voidedPoints?: number } | null {
  const { sql } = storage
  return storage.transactionSync(() => {
    const session = customerSessionOf(sql, sessionHash, now)
    if (!session) return { status: 401 as const, error: 'Silakan masuk ke akun pelanggan.' }
    if (session.isStaff) return { status: 403 as const, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
    if (!getSetting(sql, 'shopkit.points')) {
      return { status: 409 as const, error: 'Program poin sedang nonaktif. Hubungi toko untuk membatalkan penukaran.' }
    }
    const row = sql.exec<{ id: number; reward_id: number; qty: number; stock_taken: number; status: RedemptionStatus }>(
      'SELECT id, reward_id, qty, stock_taken, status FROM shopkit_redemptions WHERE code = ? AND customer_id = ?',
      code, session.customerId,
    ).toArray()[0]
    if (!row) return null
    if (row.status !== 'waiting') {
      return { status: 409 as const, error: 'Penukaran yang sudah diproses tidak bisa dibatalkan.' }
    }

    const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
    const shares = sql.exec<{ period_id: number; points: number }>(
      'SELECT period_id, points FROM shopkit_redemption_points WHERE redemption_id = ? ORDER BY period_id ASC',
      row.id,
    ).toArray()
    const plan = shares.map((share) => {
      const period = periodOf(sql, share.period_id)
      return { share, usable: !!period && isPeriodUsable(period, today) }
    })
    const voidedPoints = plan.reduce((sum, item) => sum + (item.usable ? 0 : item.share.points), 0)

    // R2: refuse silently voiding points if a period closed after the dialog opened.
    if (seenVoidedPoints !== undefined && seenVoidedPoints !== voidedPoints) {
      return {
        status: 409 as const,
        error: 'Jumlah poin yang hangus baru saja berubah. Periksa lagi sebelum membatalkan.',
        voidedPoints,
      }
    }

    for (const { share, usable } of plan) {
      if (usable) {
        post(sql, 'shopkit_point_entries', {
          customerId: session.customerId,
          periodId: share.period_id,
          delta: share.points,
          kind: 'redeem_return',
          reason: `Batal penukaran ${code}`,
          actorId: null,
          at: now,
        })
      }
    }

    restoreStock(sql, row.reward_id, row.stock_taken, now)
    sql.exec(
      "UPDATE shopkit_redemptions SET status = 'cancelled', stock_taken = 0, voided_points = ?, cancelled_at = ?, updated_at = ? WHERE id = ?",
      voidedPoints, now, now, row.id,
    )
    return { ok: true as const, status: 'cancelled' as const, voidedPoints }
  })
}

export type ActRedemptionResult =
  | { ok: true; status: RedemptionStatus }
  | { status: 409; error: string }
  | { errors: Record<string, string> }
  | null

export function actRedemption(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  actorId: number,
  code: string,
  input: RedemptionAction,
  origin = '',
  now = Date.now(),
): ActRedemptionResult {
  const { sql } = storage
  return storage.transactionSync((): ActRedemptionResult => {
    const row = sql.exec<{
      id: number
      customer_id: number | null
      reward_id: number
      reward_name: string
      qty: number
      stock_taken: number
      points_total: number
      status: RedemptionStatus
    }>('SELECT id, customer_id, reward_id, reward_name, qty, stock_taken, points_total, status FROM shopkit_redemptions WHERE code = ?', code).toArray()[0]
    if (!row) return null
    if (input.seenStatus !== undefined && row.status !== input.seenStatus) {
      return { status: 409 as const, error: 'Status penukaran baru saja berubah.' }
    }

    const mailOrigin = origin || pointsOrigin(sql) || ''
    const commonVars = {
      redemption_code: code,
      redemption_link: mailOrigin ? `${mailOrigin}/admin/customer/redemption` : '',
      reward_name: row.reward_name,
      reward_qty: formatNumber(row.qty),
      points_total: formatNumber(row.points_total),
      points_link: mailOrigin ? `${mailOrigin}/akun/poin` : '',
    }

    if (input.action === 'approve') {
      if (row.status !== 'waiting') return { status: 409 as const, error: 'Status penukaran baru saja berubah.' }
      sql.exec(
        "UPDATE shopkit_redemptions SET status = 'approved', actor_id = ?, approved_at = ?, updated_at = ? WHERE id = ?",
        actorId, now, now, row.id,
      )
      if (row.customer_id !== null && mailOrigin) {
        queuePointsMail(sql, 'redemption_approved', row.customer_id, mailOrigin, commonVars)
      }
      return { ok: true as const, status: 'approved' as const }
    }

    if (input.action === 'done') {
      if (row.status !== 'approved') return { status: 409 as const, error: 'Penukaran harus disetujui dulu.' }
      const note = typeof input.note === 'string' ? input.note.trim().slice(0, 300) : ''
      sql.exec(
        "UPDATE shopkit_redemptions SET status = 'done', note = ?, actor_id = ?, done_at = ?, updated_at = ? WHERE id = ?",
        note, actorId, now, now, row.id,
      )
      if (row.customer_id !== null && mailOrigin) {
        queuePointsMail(sql, 'redemption_done', row.customer_id, mailOrigin, { ...commonVars, delivery_note: note || '-' })
      }
      return { ok: true as const, status: 'done' as const }
    }

    if (input.action === 'reject') {
      const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
      if (reason.length < 5 || reason.length > 200) return { errors: { reason: 'Isi alasan (5 sampai 200 karakter).' } }
      if (!REJECTABLE_STATUSES.includes(row.status)) return { status: 409 as const, error: 'Penukaran ini tidak bisa ditolak.' }

      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      const shares = sql.exec<{ period_id: number; points: number }>(
        'SELECT period_id, points FROM shopkit_redemption_points WHERE redemption_id = ? ORDER BY period_id ASC',
        row.id,
      ).toArray()
      if (row.customer_id !== null) {
        let runningPeriodId: number | null = null
        for (const share of shares) {
          const period = periodOf(sql, share.period_id)
          const targetPeriodId = period && isPeriodUsable(period, today)
            ? share.period_id
            : (runningPeriodId ??= findOrCreatePeriod(sql, today).id)
          post(sql, 'shopkit_point_entries', {
            customerId: row.customer_id,
            periodId: targetPeriodId,
            delta: share.points,
            kind: 'redeem_return',
            reason: `Tolak penukaran ${code}`,
            actorId,
            at: now,
          })
        }
      }
      restoreStock(sql, row.reward_id, row.stock_taken, now)
      sql.exec(
        "UPDATE shopkit_redemptions SET status = 'rejected', stock_taken = 0, reject_reason = ?, actor_id = ?, rejected_at = ?, updated_at = ? WHERE id = ?",
        reason, actorId, now, now, row.id,
      )
      if (row.customer_id !== null && mailOrigin) {
        queuePointsMail(sql, 'redemption_rejected', row.customer_id, mailOrigin, { ...commonVars, reject_reason: reason })
      }
      return { ok: true as const, status: 'rejected' as const }
    }

    return { errors: { action: 'Tindakan tidak dikenal.' } }
  })
}

const EXPIRING_SCAN = 200
const EXPIRING_CUSTOMERS_SQL = `SELECT last.customer_id, e.after, c.email, (n.customer_id IS NOT NULL) AS told
  FROM (
    SELECT customer_id, max(id) AS last_id FROM shopkit_point_entries
    WHERE period_id = ? AND customer_id IS NOT NULL AND customer_id > ?
    GROUP BY customer_id
    ORDER BY customer_id ASC
    LIMIT ?
  ) last
  JOIN shopkit_point_entries e ON e.id = last.last_id
  JOIN shopkit_customers c ON c.id = last.customer_id
  LEFT JOIN shopkit_point_expiry_notices n ON n.customer_id = last.customer_id AND n.period_id = ?
  ORDER BY last.customer_id ASC`

/** Computes a customer's overall usable total across all open/unclosed periods (including negative past-closing debt). */
function effectiveUsableFor(sql: SqlStorage, customerId: number, today: string, openPeriods: PointPeriodRow[]): number {
  const balances: number[] = []
  for (const p of openPeriods) {
    const bal = amountOf(sql, 'shopkit_point_entries', customerId, p.id)
    if (isPeriodUsable(p, today)) balances.push(bal)
    else if (isPeriodPastClosing(p, today) && bal < 0) balances.push(bal)
  }
  return usablePointsOf(balances)
}

/**
 * Next time (ms) the alarm should wake for Poin Akan Hangus, or null when nothing is due / mail or template is off.
 * Reads only `shopkit_point_periods` (O(periods), independent of customer count): answers `now` only while a day's
 * pass is unfinished, else the start of the next day in the store's time zone, stopping at `usable_until`.
 */
export function pointsExpiringDue(sql: SqlStorage, now = Date.now()): number | null {
  if (!getSetting(sql, 'shopkit.points') || !sendsEmail(sql, 'points_expiring')) return null
  if (!pointsOrigin(sql)) return null
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const periods = sql.exec<{ id: number; usable_until: string; warn_done_day: string | null }>(
    'SELECT id, usable_until, warn_done_day FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL ORDER BY usable_until ASC, id ASC',
  ).toArray()
  let earliest: number | null = null
  for (const p of periods) {
    if (today > p.usable_until) continue
    const warnDay = addDays(p.usable_until, -EXPIRING_DAYS)
    if (today < warnDay) {
      const at = dayStart(warnDay, timeZone)
      earliest = earliest === null ? at : Math.min(earliest, at)
      continue
    }
    if (p.warn_done_day !== today) return now
    if (today < p.usable_until) {
      const nextDay = dayStart(addDays(today, 1), timeZone)
      earliest = earliest === null ? nextDay : Math.min(earliest, nextDay)
    }
  }
  return earliest
}

/** Computes the shared `redeem_note` sentence for both `/akun/poin` and `Poin Akan Hangus` emails. */
function expiringNoteFor(
  sql: SqlStorage,
  customerId: number,
  usableUntil: string,
  usable: number,
  ctx: {
    mode: RewardScheduleMode
    win: (WindowJoinRow & { period_id: number }) | null
    upcoming: WindowJoinRow | null
    yearMax: number
    today: string
    yearUsed?: number
    limitYear?: string
    windowUsed?: number
  },
): string | null {
  const effectiveYear = ctx.win
    ? (ctx.win.p_until !== null ? ctx.win.p_first.slice(0, 4) : ctx.today.slice(0, 4))
    : ctx.upcoming && ctx.upcoming.first_day <= usableUntil
      ? (ctx.upcoming.p_until !== null ? ctx.upcoming.p_first.slice(0, 4) : ctx.today.slice(0, 4))
      : ctx.today.slice(0, 4)
  const yearUsed = ctx.yearMax > 0
    ? (ctx.limitYear === effectiveYear && typeof ctx.yearUsed === 'number'
      ? ctx.yearUsed
      : sql.exec<{ n: number }>(
        `SELECT coalesce(${LIMIT_COUNT_SQL}, 0) AS n FROM shopkit_redemptions
         WHERE customer_id = ? AND limit_year = ? AND status NOT IN ('rejected', 'cancelled')`,
        customerId, effectiveYear,
      ).one().n)
    : 0
  const windowUsed = ctx.win && ctx.win.max_per_customer !== null
    ? (typeof ctx.windowUsed === 'number'
      ? ctx.windowUsed
      : sql.exec<{ n: number }>(
        `SELECT coalesce(${LIMIT_COUNT_SQL}, 0) AS n FROM shopkit_redemptions
         WHERE customer_id = ? AND window_id = ? AND status NOT IN ('rejected', 'cancelled')`,
        customerId, ctx.win.id,
      ).one().n)
    : 0
  return expiringRedeemNote({
    usableUntil,
    scheduleMode: ctx.mode,
    window: ctx.win ? { lastDay: ctx.win.last_day, maxPerCustomer: ctx.win.max_per_customer } : null,
    nextWindow: ctx.upcoming ? { firstDay: ctx.upcoming.first_day, lastDay: ctx.upcoming.last_day } : null,
    yearMax: ctx.yearMax,
    yearUsed,
    limitYear: effectiveYear,
    windowUsed,
    usable,
  })
}

/**
 * Sends up to 50 Poin Akan Hangus notices per alarm step (once per customer and period, never past closing).
 * Resumes an unfinished pass from `warn_after_id` so earlier customers are not re-read; marks `warn_done_day`
 * when the entire period has been scanned for `today` (customers gaining points later are told the next day).
 */
export function sendPointsExpiringNotices(sql: SqlStorage, now = Date.now()): number {
  if (!getSetting(sql, 'shopkit.points') || !sendsEmail(sql, 'points_expiring')) return 0
  const origin = pointsOrigin(sql)
  if (!origin) return 0
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const mode = getSetting(sql, 'shopkit.rewardSchedule') as RewardScheduleMode
  const win = mode === 'windows' ? activeWindow(sql, today) : null
  const upcoming = mode === 'windows' && !win ? nextWindow(sql, today) : null
  const yearMax = getSetting(sql, 'shopkit.rewardYearMax')
  const openPeriods = sql.exec<PointPeriodRow>('SELECT * FROM shopkit_point_periods WHERE closed_at IS NULL').toArray()
  const periods = sql.exec<{ id: number; usable_until: string; warn_done_day: string | null; warn_pass_day: string | null; warn_after_id: number }>(
    'SELECT id, usable_until, warn_done_day, warn_pass_day, warn_after_id FROM shopkit_point_periods WHERE closed_at IS NULL AND usable_until IS NOT NULL AND usable_until >= ? ORDER BY usable_until ASC, id ASC',
    today,
  ).toArray()
  let sent = 0
  for (const p of periods) {
    if (sent >= EXPIRING_BATCH) break
    const warnDay = addDays(p.usable_until, -EXPIRING_DAYS)
    if (today < warnDay || p.warn_done_day === today) continue
    let afterId = p.warn_pass_day === today ? p.warn_after_id : 0
    for (;;) {
      const rows = sql.exec<{ customer_id: number; after: number; email: string; told: number }>(
        EXPIRING_CUSTOMERS_SQL, p.id, afterId, EXPIRING_SCAN, p.id,
      ).toArray()
      if (!rows.length) {
        sql.exec('UPDATE shopkit_point_periods SET warn_done_day = ?, warn_pass_day = NULL, warn_after_id = 0 WHERE id = ?', today, p.id)
        break
      }
      let finished = false
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!
        afterId = r.customer_id
        if (!r.told && r.after > 0 && validEmail(r.email)) {
          const usableTotal = effectiveUsableFor(sql, r.customer_id, today, openPeriods)
          if (usableTotal > 0) {
            const expiringAmount = Math.min(r.after, usableTotal)
            const use = pointsUseSetting(sql)
            const redeemNote = use === 'balance'
              ? (getSetting(sql, 'shopkit.balance') ? `Ubah menjadi saldo paling lambat ${dateLabel(p.usable_until)}.` : null)
              : expiringNoteFor(sql, r.customer_id, p.usable_until, usableTotal, {
                mode, win, upcoming, yearMax, today,
              })
            const ok = queueCustomerMail(sql, 'points_expiring', r.customer_id, origin, {
              points_amount: formatNumber(expiringAmount),
              usable_until: dateLabel(p.usable_until),
              redeem_note: redeemNote ?? '',
              points_link: `${origin}/akun/poin`,
            })
            if (ok) {
              sql.exec('INSERT INTO shopkit_point_expiry_notices (customer_id, period_id, sent_at) VALUES (?, ?, ?)', r.customer_id, p.id, now)
              sent++
            }
          }
        }
        if (sent >= EXPIRING_BATCH) {
          finished = i === rows.length - 1 && rows.length < EXPIRING_SCAN
          break
        }
      }
      if (sent >= EXPIRING_BATCH) {
        if (finished) {
          sql.exec('UPDATE shopkit_point_periods SET warn_done_day = ?, warn_pass_day = NULL, warn_after_id = 0 WHERE id = ?', today, p.id)
        } else {
          sql.exec('UPDATE shopkit_point_periods SET warn_pass_day = ?, warn_after_id = ? WHERE id = ?', today, afterId, p.id)
        }
        break
      }
      if (rows.length < EXPIRING_SCAN) {
        sql.exec('UPDATE shopkit_point_periods SET warn_done_day = ?, warn_pass_day = NULL, warn_after_id = 0 WHERE id = ?', today, p.id)
        break
      }
    }
  }
  return sent
}
