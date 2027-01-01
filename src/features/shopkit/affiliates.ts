// Paket B Stage 3 (16k): Affiliates program, terms versioning, members, privacy, and deletion cleanup (DO-only).
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting, putSetting } from '@/features/settings/server'
import {
  AFFILIATE_JOIN_LIMIT_PER_15M,
  generateAffiliateCode,
  isAffiliateCodeActive,
  normalizeAffiliateCode,
  normalizePhoneId,
  parseAffiliateClicks,
  parseAffiliatePayout,
  parseAffiliateSettings,
  type AffiliateAction,
  type AffiliateClick,
  type AffiliateJoinInput,
  type AffiliateNoCommissionReason,
  type AffiliatePayoutMethod,
  type AffiliatePayoutMode,
  type AffiliateSeparator,
  type AffiliateSettingsView,
  type AffiliateSignupPageView,
  type AffiliateStatus,
  type AffiliateSummaryMini,
  type AffiliateSummaryView,
  type AffiliateTermsVersion,
  type OrderAffiliateView,
  type PayoutStatus,
  type StoreAffiliateAdjustmentItem,
  type StoreAffiliateCommissionItem,
  type StoreAffiliateCoupon,
  type StoreAffiliatePayoutItem,
  type StoreAffiliateProduct,
  type StoreAffiliateView,
} from './affiliate-contract'
import { balanceEnabled } from './balance'
import { invalidatePayoutReminder, storefrontCacheOf } from './cache'
import { commissionBalanceOf, markOrderAffiliatePresent } from './commissions'
import type { FieldErrors } from './contract'
import { queueCustomerMail } from './notifications'
import { dayIn } from './report'
import { customerSessionOf, maskBankNumber } from './rewards'

const PAGE_SIZE = 20

type Failure = { status: 401 | 403 | 404 | 409 | 422 | 429; error: string }

export const affiliateEnabled = (sql: SqlStorage): boolean => !!getSetting(sql, 'shopkit.affiliate')
export const hasAnyAffiliate = (sql: SqlStorage): boolean =>
  sql.exec('SELECT 1 FROM shopkit_affiliates LIMIT 1').toArray().length > 0

function latestTermsRow(sql: SqlStorage): AffiliateTermsVersion | null {
  return sql.exec<AffiliateTermsVersion>(
    'SELECT version, body, created_at AS createdAt FROM shopkit_affiliate_terms ORDER BY version DESC LIMIT 1',
  ).toArray()[0] ?? null
}

function termsRow(sql: SqlStorage, version: number | null): AffiliateTermsVersion | null {
  if (version === null) return null
  return sql.exec<AffiliateTermsVersion>(
    'SELECT version, body, created_at AS createdAt FROM shopkit_affiliate_terms WHERE version = ?',
    version,
  ).toArray()[0] ?? null
}

function isCodeTaken(sql: SqlStorage, code: string, excludeId: number | null = null): boolean {
  const upper = code.toUpperCase()
  const active = sql.exec(
    'SELECT 1 FROM shopkit_affiliates WHERE code = ? AND id IS NOT ?',
    upper, excludeId,
  ).toArray().length > 0
  if (active) return true
  return sql.exec('SELECT 1 FROM shopkit_affiliate_retired_codes WHERE code = ?', upper).toArray().length > 0
}

function allocateCode(sql: SqlStorage): string {
  for (let i = 0; i < 40; i++) {
    const candidate = generateAffiliateCode()
    if (!isCodeTaken(sql, candidate)) return candidate
  }
  throw new Error('Could not generate a unique affiliate code')
}

/** Settings without `count(*)` for public/customer routes (M2). */
function affiliateConfig(sql: SqlStorage): Omit<AffiliateSettingsView, 'memberCount' | 'waitDays' | 'arrivalDays'> {
  const latest = latestTermsRow(sql)
  return {
    enabled: affiliateEnabled(sql),
    queryCode: getSetting(sql, 'shopkit.affiliateQuery') || 'affiliate',
    separator: (getSetting(sql, 'shopkit.affiliateSep') || '-') as AffiliateSeparator,
    name: getSetting(sql, 'shopkit.affiliateName') || 'Program Afiliasi',
    days: Number(getSetting(sql, 'shopkit.affiliateDays') || 30),
    rate: Number(getSetting(sql, 'shopkit.affiliateRate') || 10),
    countReseller: !!getSetting(sql, 'shopkit.affiliateReseller'),
    minPayout: Number(getSetting(sql, 'shopkit.affiliateMinPayout') || 50_000),
    payoutDay: Number(getSetting(sql, 'shopkit.affiliatePayoutDay') || 0),
    payoutMode: (getSetting(sql, 'shopkit.affiliatePayoutMode') || 'bank') as AffiliatePayoutMode,
    signupOpen: getSetting(sql, 'shopkit.affiliateSignup') !== false,
    autoApprove: !!getSetting(sql, 'shopkit.affiliateAutoApprove'),
    terms: latest?.body ?? '',
    termsVersion: latest?.version ?? null,
    balanceEnabled: balanceEnabled(sql),
  }
}

export function affiliateSettings(sql: SqlStorage): AffiliateSettingsView {
  const memberCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_affiliates').one().n
  return {
    ...affiliateConfig(sql),
    memberCount,
    waitDays: Number(getSetting(sql, 'shopkit.waitDays') ?? 7),
    arrivalDays: Number(getSetting(sql, 'shopkit.arrivalDays') ?? 14),
  }
}

export function saveAffiliateSettings(
  sql: SqlStorage,
  actorId: number,
  raw: unknown,
  origin: string,
  now = Date.now(),
): { ok: true; settings: AffiliateSettingsView } | FieldErrors | null {
  const parsed = parseAffiliateSettings(raw)
  if (!parsed) return null
  if ('errors' in parsed) return parsed
  const input = parsed.value

  const prevMode = (getSetting(sql, 'shopkit.affiliatePayoutMode') || 'bank') as AffiliatePayoutMode
  // M3: refuse only a change TO balance/both while Saldo Pelanggan is off so staff can still save or turn off the program.
  if (input.payoutMode !== 'bank' && input.payoutMode !== prevMode && !balanceEnabled(sql)) {
    return { errors: { payoutMode: 'Nyalakan Saldo Pelanggan dulu di Apps > Saldo Pelanggan.' } }
  }

  const latest = latestTermsRow(sql)
  if (input.enabled && !input.terms && !latest) {
    return { errors: { terms: 'Isi syarat program sebelum mengaktifkan Afiliasi.' } }
  }

  putSetting(sql, 'shopkit.affiliate', input.enabled, actorId)
  putSetting(sql, 'shopkit.affiliateQuery', input.queryCode, actorId)
  putSetting(sql, 'shopkit.affiliateSep', input.separator, actorId)
  putSetting(sql, 'shopkit.affiliateName', input.name, actorId)
  putSetting(sql, 'shopkit.affiliateDays', input.days, actorId)
  putSetting(sql, 'shopkit.affiliateRate', input.rate, actorId)
  putSetting(sql, 'shopkit.affiliateReseller', input.countReseller, actorId)
  putSetting(sql, 'shopkit.affiliateMinPayout', input.minPayout, actorId)
  putSetting(sql, 'shopkit.affiliatePayoutDay', input.payoutDay, actorId)
  putSetting(sql, 'shopkit.affiliatePayoutMode', input.payoutMode, actorId)
  putSetting(sql, 'shopkit.affiliateSignup', input.signupOpen, actorId)
  putSetting(sql, 'shopkit.affiliateAutoApprove', input.autoApprove, actorId)
  if (origin) putSetting(sql, 'shopkit.affiliateOrigin', origin, actorId)

  if (input.terms && input.terms !== (latest?.body ?? '')) {
    const nextVersion = (latest?.version ?? 0) + 1
    sql.exec(
      'INSERT INTO shopkit_affiliate_terms (version, body, created_by, created_at) VALUES (?, ?, ?, ?)',
      nextVersion, input.terms, actorId, now,
    )
  }
  invalidatePayoutReminder(sql)
  return { ok: true, settings: affiliateSettings(sql) }
}

type AffRow = {
  id: number
  customer_id: number | null
  code: string
  status: AffiliateStatus
  payout_method: AffiliatePayoutMethod
  bank_name: string | null
  bank_number: string | null
  bank_owner: string | null
  reason: string
  agreed_version: number | null
  agreed_at: number | null
  created_at: number
  updated_at: number
  customer_code: string | null
  first_name: string | null
  last_name: string | null
  email: string | null
}

const AFF_SELECT = `SELECT a.id, a.customer_id, a.code, a.status, a.payout_method, a.bank_name, a.bank_number, a.bank_owner,
  a.reason, a.agreed_version, a.agreed_at, a.created_at, a.updated_at,
  c.code AS customer_code, c.first_name, c.last_name, c.email
  FROM shopkit_affiliates a
  LEFT JOIN shopkit_customers c ON c.id = a.customer_id`

function toView(r: AffRow, fullBank: boolean): AffiliateSummaryView {
  return {
    id: r.id,
    code: r.code,
    status: r.status,
    payoutMethod: r.payout_method,
    bankName: r.bank_name,
    bankNumber: r.bank_number ? (fullBank ? r.bank_number : maskBankNumber(r.bank_number)) : null,
    bankOwner: fullBank ? r.bank_owner : null,
    reason: r.reason,
    agreedVersion: r.agreed_version,
    agreedAt: r.agreed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    customer: r.customer_code ? { code: r.customer_code, name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(), email: r.email ?? '' } : null,
  }
}

export function listAffiliates(
  sql: SqlStorage,
  opts: { status?: string; q?: string; page?: number },
  _fullBank = false, // List endpoint ALWAYS masks bank numbers and omits bankOwner!
): { items: AffiliateSummaryView[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const where: string[] = []
  const args: SqlStorageValue[] = []
  if (opts.status && opts.status !== 'all' && ['waiting', 'pending_terms', 'active', 'rejected', 'stopped'].includes(opts.status)) {
    where.push('a.status = ?')
    args.push(opts.status)
  }
  const q = (opts.q ?? '').trim()
  if (q) {
    const like = `%${q}%`
    where.push('(a.code LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ? OR c.email LIKE ? OR c.code LIKE ?)')
    args.push(like, like, like, like, like)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = sql.exec<{ n: number }>(
    `SELECT count(*) AS n FROM shopkit_affiliates a LEFT JOIN shopkit_customers c ON c.id = a.customer_id ${clause}`,
    ...args,
  ).one().n
  const rows = sql.exec<AffRow>(
    `${AFF_SELECT} ${clause} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE, (page - 1) * PAGE_SIZE,
  ).toArray()
  return { items: rows.map((r) => toView(r, false)), total, page, pageSize: PAGE_SIZE }
}

export function getAffiliate(sql: SqlStorage, id: number, fullBank: boolean): AffiliateSummaryView | null {
  const row = sql.exec<AffRow>(`${AFF_SELECT} WHERE a.id = ?`, id).toArray()[0]
  return row ? toView(row, fullBank) : null
}

/** Staff adds a `login` customer directly (`pending_terms` until they accept terms at `/akun/afiliasi`). */
export function addAffiliateByStaff(
  sql: SqlStorage,
  actorId: number,
  customerCode: string,
  now = Date.now(),
): { ok: true; id: number; code: string; status: AffiliateStatus } | Failure | null {
  const customer = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE code = ?', customerCode).toArray()[0]
  if (!customer) return null
  if (customer.type !== 'login') return { status: 422, error: 'Hanya pelanggan Bisa Login yang dapat menjadi afiliasi.' }
  const existing = sql.exec<{ id: number; code: string; status: AffiliateStatus; agreed_version: number | null }>(
    'SELECT id, code, status, agreed_version FROM shopkit_affiliates WHERE customer_id = ?',
    customer.id,
  ).toArray()[0]
  if (existing) {
    // M4: staff may take back a rejection (active when terms were already agreed to, else pending_terms).
    if (existing.status === 'rejected') {
      const next: AffiliateStatus = existing.agreed_version !== null ? 'active' : 'pending_terms'
      sql.exec("UPDATE shopkit_affiliates SET status = ?, reason = '', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?", next, actorId, now, now, existing.id)
      return { ok: true, id: existing.id, code: existing.code, status: next }
    }
    return { status: 409, error: 'Pelanggan ini sudah terdaftar sebagai afiliasi.' }
  }
  const code = allocateCode(sql)
  const id = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_affiliates (customer_id, code, status, payout_method, reason, agreed_version, agreed_at, decided_by, decided_at, created_at, updated_at)
     VALUES (?, ?, 'pending_terms', 'bank', '', NULL, NULL, ?, ?, ?, ?) RETURNING id`,
    customer.id, code, actorId, now, now, now,
  ).one().id
  return { ok: true, id, code, status: 'pending_terms' }
}

export function actAffiliate(
  sql: SqlStorage,
  actorId: number,
  id: number,
  input: AffiliateAction,
  origin: string,
  now = Date.now(),
): { ok: true; status: AffiliateStatus; code: string } | FieldErrors | Failure | null {
  const row = sql.exec<AffRow>(`${AFF_SELECT} WHERE a.id = ?`, id).toArray()[0]
  if (!row) return null

  if (input.action === 'approve') {
    if (row.status !== 'waiting') return { status: 409, error: 'Hanya pendaftaran yang menunggu yang bisa disetujui.' }
    if (row.customer_id === null) return { status: 409, error: 'Akun pelanggan sudah dihapus.' }
    sql.exec("UPDATE shopkit_affiliates SET status = 'active', reason = '', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?", actorId, now, now, id)
    if (origin) queueCustomerMail(sql, 'affiliate_approved', row.customer_id, origin, { affiliate_code: row.code, affiliate_link: `${origin}/akun/afiliasi` })
    return { ok: true, status: 'active', code: row.code }
  }
  if (input.action === 'reject') {
    if (row.status !== 'waiting') return { status: 409, error: 'Hanya pendaftaran yang menunggu yang bisa ditolak.' }
    sql.exec("UPDATE shopkit_affiliates SET status = 'rejected', reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?", input.reason, actorId, now, now, id)
    if (origin && row.customer_id !== null) queueCustomerMail(sql, 'affiliate_rejected', row.customer_id, origin, { reject_reason: input.reason, signup_link: `${origin}/daftar-afiliasi` })
    return { ok: true, status: 'rejected', code: row.code }
  }
  if (input.action === 'stop') {
    // M4: stop only from active or pending_terms so rejected/waiting cannot bypass approval via stop+restart.
    if (row.status !== 'active' && row.status !== 'pending_terms') {
      return { status: 409, error: 'Hanya afiliasi berstatus Aktif atau Belum setuju syarat yang bisa dihentikan.' }
    }
    sql.exec("UPDATE shopkit_affiliates SET status = 'stopped', reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?", input.reason, actorId, now, now, id)
    return { ok: true, status: 'stopped', code: row.code }
  }
  if (input.action === 'restart') {
    if (row.status !== 'stopped') return { status: 409, error: 'Hanya afiliasi yang dihentikan yang bisa diaktifkan lagi.' }
    if (row.customer_id === null) return { status: 409, error: 'Akun pelanggan sudah dihapus.' }
    const next: AffiliateStatus = row.agreed_version !== null ? 'active' : 'pending_terms'
    sql.exec('UPDATE shopkit_affiliates SET status = ?, reason = \'\', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?', next, actorId, now, now, id)
    return { ok: true, status: next, code: row.code }
  }
  if (input.action === 'code') {
    const next = normalizeAffiliateCode(input.code)
    if (!next) return { errors: { code: 'Kode harus 3–20 huruf besar atau angka tanpa pemisah.' } }
    if (next === row.code) return { ok: true, status: row.status, code: row.code }
    if (isCodeTaken(sql, next, id)) return { status: 409, error: 'Kode ini sudah pernah dipakai. Pilih kode lain.' }
    sql.exec('INSERT OR IGNORE INTO shopkit_affiliate_retired_codes (code, retired_at) VALUES (?, ?)', row.code, now)
    sql.exec('UPDATE shopkit_affiliates SET code = ?, updated_at = ? WHERE id = ?', next, now, id)
    return { ok: true, status: row.status, code: next }
  }
  return null
}

/** Lightweight `/akun` summary (no terms text, no member count). Null while off or not a member (M2, M5). */
export function affiliateSummary(sql: SqlStorage, sessionHash: string | null): AffiliateSummaryMini | null {
  if (!affiliateEnabled(sql)) return null
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return null
  return sql.exec<AffiliateSummaryMini>(
    'SELECT code, status FROM shopkit_affiliates WHERE customer_id = ?',
    session.customerId,
  ).toArray()[0] ?? null
}

/** `/daftar-afiliasi` view; returns null when program is off. Zero `count(*)` scans (M2). */
export function affiliateSignupPage(sql: SqlStorage, sessionHash: string | null): AffiliateSignupPageView | null {
  if (!affiliateEnabled(sql)) return null
  const cfg = affiliateConfig(sql)
  const session = customerSessionOf(sql, sessionHash)
  const customer = session
    ? sql.exec<{ id: number; first_name: string; last_name: string; email: string; type: 'login' | 'manual' }>(
        'SELECT id, first_name, last_name, email, type FROM shopkit_customers WHERE id = ?',
        session.customerId,
      ).toArray()[0]
    : undefined
  const mem = customer
    ? sql.exec<{ status: AffiliateStatus; code: string; reason: string }>(
        'SELECT status, code, reason FROM shopkit_affiliates WHERE customer_id = ?',
        customer.id,
      ).toArray()[0]
    : undefined
  return {
    program: {
      name: cfg.name, rate: cfg.rate, days: cfg.days, minPayout: cfg.minPayout,
      payoutDay: cfg.payoutDay, payoutMode: cfg.payoutMode, autoApprove: cfg.autoApprove, signupOpen: cfg.signupOpen,
    },
    balanceEnabled: cfg.balanceEnabled,
    latestTerms: latestTermsRow(sql),
    account: customer && session ? { name: `${customer.first_name} ${customer.last_name}`.trim(), email: customer.email, type: customer.type, isStaffSession: session.isStaff } : null,
    membership: mem ?? null,
  }
}

export function joinAffiliate(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  sessionHash: string | null,
  input: AffiliateJoinInput,
  clientKey: string,
  origin: string,
  now = Date.now(),
): { ok: true; id: number; code: string; status: AffiliateStatus } | { status: 409; error: string; latestTerms: AffiliateTermsVersion } | FieldErrors | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (!affiliateEnabled(sql)) return { status: 404 as const, error: 'Program afiliasi sedang tidak aktif.' }
    const cfg = affiliateConfig(sql)
    if (!cfg.signupOpen) return { status: 404 as const, error: 'Pendaftaran afiliasi sedang ditutup.' }
    const session = customerSessionOf(sql, sessionHash)
    if (!session) return { status: 401 as const, error: 'Masuk ke akunmu dulu.' }
    if (session.isStaff) return { status: 403 as const, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
    const customer = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE id = ?', session.customerId).toArray()[0]
    if (!customer || customer.type !== 'login') return { status: 403 as const, error: 'Hanya pelanggan Bisa Login yang bisa mendaftar.' }
    const latest = latestTermsRow(sql)
    if (!latest) return { status: 422 as const, error: 'Syarat program belum tersedia.' }
    // M1: customer must have seen the exact latest terms version before agreeing.
    if (input.termsVersion !== latest.version) {
      return { status: 409 as const, error: 'Syarat baru saja diperbarui. Baca dulu yang baru.', latestTerms: latest }
    }
    if (!input.agreed) return { errors: { agreed: 'Centang persetujuan syarat terlebih dahulu.' } } as FieldErrors
    if (input.payoutMethod === 'balance' && (cfg.payoutMode === 'bank' || !cfg.balanceEnabled)) {
      return { errors: { payoutMethod: 'Pencairan ke Saldo tidak tersedia saat ini.' } } as FieldErrors
    }
    if (input.payoutMethod === 'bank' && cfg.payoutMode === 'balance') {
      return { errors: { payoutMethod: 'Pencairan saat ini hanya lewat Saldo.' } } as FieldErrors
    }
    const existing = sql.exec<{ id: number; code: string; status: AffiliateStatus }>(
      'SELECT id, code, status FROM shopkit_affiliates WHERE customer_id = ?',
      customer.id,
    ).toArray()[0]
    if (existing && existing.status !== 'rejected') {
      return { status: 409 as const, error: 'Kamu sudah terdaftar di program afiliasi.' }
    }
    const limited = reserveAttemptKeys(sql, [[`shopkit-aff-join:${customer.id}`, AFFILIATE_JOIN_LIMIT_PER_15M], [`shopkit-aff-join-ip:${clientKey}`, 20]])
    if (limited) return { status: 429 as const, error: limited.error }
    const nextStatus: AffiliateStatus = cfg.autoApprove ? 'active' : 'waiting'
    let id: number
    let code: string
    if (existing) {
      id = existing.id
      code = existing.code
      sql.exec(
        `UPDATE shopkit_affiliates SET status = ?, payout_method = ?, bank_name = ?, bank_number = ?, bank_owner = ?,
         reason = '', agreed_version = ?, agreed_at = ?, updated_at = ? WHERE id = ?`,
        nextStatus, input.payoutMethod,
        input.payoutMethod === 'bank' ? input.bankName : null,
        input.payoutMethod === 'bank' ? input.bankNumber : null,
        input.payoutMethod === 'bank' ? input.bankOwner : null,
        latest.version, now, now, id,
      )
    } else {
      code = allocateCode(sql)
      id = sql.exec<{ id: number }>(
        `INSERT INTO shopkit_affiliates (customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, reason, agreed_version, agreed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?) RETURNING id`,
        customer.id, code, nextStatus, input.payoutMethod,
        input.payoutMethod === 'bank' ? input.bankName : null,
        input.payoutMethod === 'bank' ? input.bankNumber : null,
        input.payoutMethod === 'bank' ? input.bankOwner : null,
        latest.version, now, now, now,
      ).one().id
    }
    sql.exec(
      'INSERT INTO shopkit_affiliate_agreements (affiliate_id, customer_id, version, agreed_at) VALUES (?, ?, ?, ?)',
      id, customer.id, latest.version, now,
    )
    if (origin && nextStatus === 'waiting') {
      queueCustomerMail(sql, 'staff_affiliate_application', customer.id, origin, { affiliate_code: code, application_link: `${origin}/admin/affiliate/list` })
    }
    return { ok: true as const, id, code, status: nextStatus }
  })
}

export function storeAffiliateView(sql: SqlStorage, sessionHash: string | null, origin = ''): StoreAffiliateView | null {
  // M5: customer page returns 404 while program is off.
  if (!affiliateEnabled(sql)) return null
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return null
  const row = sql.exec<AffRow>(`${AFF_SELECT} WHERE a.customer_id = ?`, session.customerId).toArray()[0]
  if (!row) return null
  const latest = latestTermsRow(sql)
  const agreed = termsRow(sql, row.agreed_version)
  const mask = session.isStaff
  const storedOrigin = origin || (getSetting(sql, 'shopkit.affiliateOrigin') || '')
  const bal = commissionBalanceOf(sql, row.id)
  const now = Date.now()
  const payoutMode = (getSetting(sql, 'shopkit.affiliatePayoutMode') || 'bank') as AffiliatePayoutMode
  const separator = (getSetting(sql, 'shopkit.affiliateSep') || '-') as AffiliateSeparator
  const balOn = balanceEnabled(sql)
  let coupons: StoreAffiliateCoupon[] = []
  let products: StoreAffiliateProduct[] = []
  if (row.status === 'active') {
    const discRows = sql.exec<{ code: string; name: string; starts_at: number | null; ends_at: number | null }>(
      `SELECT code, name, starts_at, ends_at FROM shopkit_discounts
       WHERE affiliate = 1 AND active = 1 AND code IS NOT NULL AND code <> ''
         AND (starts_at IS NULL OR starts_at <= ?)
         AND (ends_at IS NULL OR ends_at >= ?)
       ORDER BY id DESC LIMIT 50`,
      now, now,
    ).toArray()
    coupons = discRows.map((d) => ({
      code: d.code,
      combinedCode: `${d.code}${separator}${row.code}`,
      name: d.name,
    }))
    products = sql.exec<{ name: string; slug: string }>(
      `SELECT name, slug FROM shopkit_products
       WHERE visibility = 'public'
       ORDER BY id DESC LIMIT 100`,
    ).toArray()
  }
  return {
    programEnabled: true,
    programName: getSetting(sql, 'shopkit.affiliateName') || 'Program Afiliasi',
    payoutMode,
    balanceEnabled: balOn,
    isStaffSession: session.isStaff,
    code: row.code,
    status: row.status,
    payoutMethod: row.payout_method,
    bankName: row.bank_name,
    bankNumber: row.bank_number ? (mask ? maskBankNumber(row.bank_number) : row.bank_number) : null,
    bankOwner: mask ? null : row.bank_owner,
    reason: row.reason,
    agreedVersion: row.agreed_version,
    agreedAt: row.agreed_at,
    agreedTerms: agreed,
    latestTerms: latest,
    needsAgreement: latest !== null && (row.agreed_version === null || row.agreed_version < latest.version),
    rules: {
      queryCode: getSetting(sql, 'shopkit.affiliateQuery') || 'affiliate',
      separator,
      days: Number(getSetting(sql, 'shopkit.affiliateDays') || 30),
      rate: Number(getSetting(sql, 'shopkit.affiliateRate') || 10),
      waitDays: Number(getSetting(sql, 'shopkit.waitDays') ?? 7),
      arrivalDays: Number(getSetting(sql, 'shopkit.arrivalDays') ?? 14),
      minPayout: Number(getSetting(sql, 'shopkit.affiliateMinPayout') || 50_000),
      payoutDay: Number(getSetting(sql, 'shopkit.affiliatePayoutDay') || 0),
      countReseller: !!getSetting(sql, 'shopkit.affiliateReseller'),
      origin: storedOrigin,
    },
    balance: bal,
    coupons,
    products,
  }
}

/**
 * Storefront `/akun/afiliasi` paginated commissions (strictly own rows, NEVER joins orders or exposes buyer/order/product PII).
 */
export function storeAffiliateCommissions(
  sql: SqlStorage,
  sessionHash: string | null,
  page = 1,
): { items: StoreAffiliateCommissionItem[]; hasMore: boolean; page: number; pageSize: number } | null {
  if (!affiliateEnabled(sql)) return null
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return null
  const aff = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE customer_id = ?', session.customerId).toArray()[0]
  if (!aff) return null
  const p = Math.max(1, Math.floor(page))
  const offset = (p - 1) * PAGE_SIZE
  const tz = getSetting(sql, 'shopkit.timezone')
  const rawRows = sql.exec<{
    source: 'link' | 'coupon'; coupon_code: string | null; rate: number; net: number; amount: number
    state: StoreAffiliateCommissionItem['state']; cancel_reason: string | null; ready_day: string | null; updated_at: number
  }>(
    `SELECT source, coupon_code, rate, net, amount, state, cancel_reason, ready_day, updated_at
     FROM shopkit_commissions INDEXED BY shopkit_commissions_aff_order
     WHERE affiliate_id = ?
     ORDER BY order_id DESC LIMIT ? OFFSET ?`,
    aff.id, PAGE_SIZE + 1, offset,
  ).toArray()
  const hasMore = rawRows.length > PAGE_SIZE
  const rows = hasMore ? rawRows.slice(0, PAGE_SIZE) : rawRows
  return {
    items: rows.map((r) => ({
      date: r.ready_day ?? dayIn(r.updated_at, tz),
      source: r.source,
      couponCode: r.coupon_code,
      rate: r.rate,
      net: r.net,
      amount: r.amount,
      state: r.state,
      cancelReason: r.state === 'cancelled' ? (r.cancel_reason ?? null) : null,
    })),
    hasMore,
    page: p,
    pageSize: PAGE_SIZE,
  }
}

/** Storefront `/akun/afiliasi` paginated staff adjustments (`Penyesuaian`, strictly own rows, no staff actor). */
export function storeAffiliateAdjustments(
  sql: SqlStorage,
  sessionHash: string | null,
  page = 1,
): { items: StoreAffiliateAdjustmentItem[]; hasMore: boolean; page: number; pageSize: number } | null {
  if (!affiliateEnabled(sql)) return null
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return null
  const aff = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE customer_id = ?', session.customerId).toArray()[0]
  if (!aff) return null
  const p = Math.max(1, Math.floor(page))
  const offset = (p - 1) * PAGE_SIZE
  const rawRows = sql.exec<{ effective_day: string; delta: number; after: number; reason: string }>(
    `SELECT effective_day, delta, after, reason
     FROM shopkit_commission_entries INDEXED BY shopkit_commission_entries_aff
     WHERE affiliate_id = ? AND kind = 'staff'
     ORDER BY id DESC LIMIT ? OFFSET ?`,
    aff.id, PAGE_SIZE + 1, offset,
  ).toArray()
  const hasMore = rawRows.length > PAGE_SIZE
  const rows = hasMore ? rawRows.slice(0, PAGE_SIZE) : rawRows
  return {
    items: rows.map((r) => ({ date: r.effective_day, delta: r.delta, after: r.after, reason: r.reason })),
    hasMore,
    page: p,
    pageSize: PAGE_SIZE,
  }
}

/** Storefront `/akun/afiliasi` paginated payouts (strictly own rows, masked bank number, no internal note/actor). */
export function storeAffiliatePayouts(
  sql: SqlStorage,
  sessionHash: string | null,
  page = 1,
): { items: StoreAffiliatePayoutItem[]; hasMore: boolean; page: number; pageSize: number } | null {
  if (!affiliateEnabled(sql)) return null
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return null
  const aff = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE customer_id = ?', session.customerId).toArray()[0]
  if (!aff) return null
  const p = Math.max(1, Math.floor(page))
  const offset = (p - 1) * PAGE_SIZE
  const rawRows = sql.exec<{
    paid_date: string; method: AffiliatePayoutMethod; gross_amount: number; tax_amount: number; net_amount: number
    months: string; status: PayoutStatus; cancel_reason: string | null; bank_name: string | null; bank_number: string | null
  }>(
    `SELECT paid_date, method, gross_amount, tax_amount, net_amount, months, status, cancel_reason, bank_name, bank_number
     FROM shopkit_affiliate_payouts INDEXED BY shopkit_affiliate_payouts_aff
     WHERE affiliate_id = ?
     ORDER BY id DESC LIMIT ? OFFSET ?`,
    aff.id, PAGE_SIZE + 1, offset,
  ).toArray()
  const hasMore = rawRows.length > PAGE_SIZE
  const rows = hasMore ? rawRows.slice(0, PAGE_SIZE) : rawRows
  return {
    items: rows.map((r) => ({
      paidDate: r.paid_date,
      method: r.method,
      grossAmount: r.gross_amount,
      taxAmount: r.tax_amount,
      netAmount: r.net_amount,
      months: r.months ? r.months.split(',').filter(Boolean) : [],
      status: r.status,
      cancelReason: r.status === 'cancelled' ? r.cancel_reason : null,
      bankName: r.bank_name,
      bankNumber: r.bank_number ? maskBankNumber(r.bank_number) : null,
    })),
    hasMore,
    page: p,
    pageSize: PAGE_SIZE,
  }
}

/** Admin helper for customer detail page (`/admin/customer/:code/detail`): looks up affiliate summary (bank masked unless `affiliate.payout`). */
export function getAffiliateByCustomerCode(sql: SqlStorage, customerCode: string, fullBank: boolean): AffiliateSummaryView | null {
  const row = sql.exec<AffRow>(`${AFF_SELECT} WHERE c.code = ?`, customerCode).toArray()[0]
  return row ? toView(row, fullBank) : null
}

export function agreeAffiliateTerms(
  sql: SqlStorage,
  sessionHash: string | null,
  version: number,
  now = Date.now(),
): { ok: true; status: AffiliateStatus; agreedVersion: number } | Failure {
  if (!affiliateEnabled(sql)) return { status: 404, error: 'Program afiliasi sedang tidak aktif.' }
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return { status: 401, error: 'Masuk ke akunmu dulu.' }
  if (session.isStaff) return { status: 403, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
  const row = sql.exec<{ id: number; status: AffiliateStatus; agreed_version: number | null }>(
    'SELECT id, status, agreed_version FROM shopkit_affiliates WHERE customer_id = ?',
    session.customerId,
  ).toArray()[0]
  if (!row) return { status: 404, error: 'Keanggotaan afiliasi tidak ditemukan.' }
  const latest = latestTermsRow(sql)
  if (!latest || latest.version !== version) return { status: 409, error: 'Syarat baru saja diperbarui. Muat ulang halaman.' }
  const nextStatus: AffiliateStatus = row.status === 'pending_terms' ? 'active' : row.status
  sql.exec('UPDATE shopkit_affiliates SET status = ?, agreed_version = ?, agreed_at = ?, updated_at = ? WHERE id = ?', nextStatus, latest.version, now, now, row.id)
  sql.exec('INSERT INTO shopkit_affiliate_agreements (affiliate_id, customer_id, version, agreed_at) VALUES (?, ?, ?, ?)', row.id, session.customerId, latest.version, now)
  return { ok: true, status: nextStatus, agreedVersion: latest.version }
}

export function updateAffiliatePayout(
  sql: SqlStorage,
  sessionHash: string | null,
  raw: unknown,
  now = Date.now(),
): { ok: true } | FieldErrors | Failure {
  if (!affiliateEnabled(sql)) return { status: 404, error: 'Program afiliasi sedang tidak aktif.' }
  const session = customerSessionOf(sql, sessionHash)
  if (!session) return { status: 401, error: 'Masuk ke akunmu dulu.' }
  if (session.isStaff) return { status: 403, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' }
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE customer_id = ?', session.customerId).toArray()[0]
  if (!row) return { status: 404, error: 'Keanggotaan afiliasi tidak ditemukan.' }
  const parsed = parseAffiliatePayout(raw, true)
  if (!parsed) return { status: 422, error: 'Permintaan tidak valid.' }
  if ('errors' in parsed) return parsed
  const input = parsed.value
  const cfg = affiliateConfig(sql)
  if (input.payoutMethod === 'balance' && (cfg.payoutMode === 'bank' || !cfg.balanceEnabled)) {
    return { errors: { payoutMethod: 'Pencairan ke Saldo tidak tersedia saat ini.' } }
  }
  if (input.payoutMethod === 'bank' && cfg.payoutMode === 'balance') {
    return { errors: { payoutMethod: 'Pencairan saat ini hanya lewat Saldo.' } }
  }
  sql.exec(
    'UPDATE shopkit_affiliates SET payout_method = ?, bank_name = ?, bank_number = ?, bank_owner = ?, updated_at = ? WHERE id = ?',
    input.payoutMethod,
    input.payoutMethod === 'bank' ? input.bankName : null,
    input.payoutMethod === 'bank' ? input.bankNumber : null,
    input.payoutMethod === 'bank' ? input.bankOwner : null,
    now, row.id,
  )
  return { ok: true }
}

/** Retires the affiliate's code, erases bank & agreement personal data, and detaches the customer row. */
export function anonymizeCustomerAffiliate(sql: SqlStorage, customerId: number, now = Date.now()): void {
  const row = sql.exec<{ id: number; code: string }>(
    'SELECT id, code FROM shopkit_affiliates WHERE customer_id = ?',
    customerId,
  ).toArray()[0]
  if (!row) return
  sql.exec('INSERT OR IGNORE INTO shopkit_affiliate_retired_codes (code, retired_at) VALUES (?, ?)', row.code, now)
  sql.exec('DELETE FROM shopkit_affiliate_agreements WHERE affiliate_id = ?', row.id)
  // M6: erase reason too (may contain a customer's name).
  sql.exec(
    `UPDATE shopkit_affiliates
     SET customer_id = NULL, status = 'stopped', bank_name = NULL, bank_number = NULL, bank_owner = NULL,
         reason = '', agreed_version = NULL, agreed_at = NULL, updated_at = ?
     WHERE id = ?`,
    now, row.id,
  )
  // P5: erase bank account snapshots, note, and cancel_reason in payout records + payout reasons in ledger (keep amounts intact).
  sql.exec(
    `UPDATE shopkit_affiliate_payouts
     SET bank_name = NULL, bank_number = NULL, bank_owner = NULL, note = '', cancel_reason = NULL
     WHERE affiliate_id = ?`,
    row.id,
  )
  sql.exec(
    `UPDATE shopkit_commission_entries
     SET reason = ''
     WHERE affiliate_id = ? AND kind IN ('payout', 'payout_cancel')`,
    row.id,
  )
  invalidatePayoutReminder(sql)
}

// --- 16l: storefront query code, coupon lookup, and order attribution ---

/** Cached query param name for public storefront pages; null when affiliates are off (0 extra reads when warm). */
export function storeAffiliateQuery(sql: SqlStorage): string | null {
  const cache = storefrontCacheOf(sql)
  if (cache.affiliateQuery !== undefined) return cache.affiliateQuery
  const q = affiliateEnabled(sql) ? (getSetting(sql, 'shopkit.affiliateQuery') || 'affiliate') : null
  cache.affiliateQuery = q
  return q
}

export type AffiliateForAttribution = {
  id: number
  code: string
  status: AffiliateStatus
  agreedVersion: number | null
  customerId: number | null
  email: string
  phone: string
}

/** Looks up an affiliate by uppercase code using the unique index on `shopkit_affiliates.code`. */
export function lookupAffiliateForAttribution(sql: SqlStorage, code: string): AffiliateForAttribution | null {
  const norm = normalizeAffiliateCode(code)
  if (!norm) return null
  const row = sql.exec<{
    id: number
    code: string
    status: AffiliateStatus
    agreed_version: number | null
    customer_id: number | null
    email: string | null
    phone: string | null
  }>(
    `SELECT a.id, a.code, a.status, a.agreed_version, a.customer_id, c.email, c.phone
     FROM shopkit_affiliates a
     LEFT JOIN shopkit_customers c ON c.id = a.customer_id
     WHERE a.code = ?`,
    norm,
  ).toArray()[0]
  if (!row) return null
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    agreedVersion: row.agreed_version,
    customerId: row.customer_id,
    email: (row.email ?? '').trim().toLowerCase(),
    phone: normalizePhoneId(row.phone ?? ''),
  }
}

export type OrderAffiliateAttribution = {
  affiliateId: number
  rate: number
  source: 'link' | 'coupon'
  couponCode: string | null
  noCommissionReason: AffiliateNoCommissionReason | null
}

/**
 * Resolves which affiliate (if any) owns an order. Returns `null` immediately with 0 extra reads when there is neither
 * an affiliate coupon match nor any link clicks.
 */
export function resolveOrderAffiliate(
  sql: SqlStorage,
  opts: {
    couponAffiliate: { aff: AffiliateForAttribution; couponCode: string } | null
    clicks: AffiliateClick[] | undefined
    signedInCustomerId: number | null
    groupId: number | null
    buyerEmail: string
    buyerPhone: string
    now: number
  },
): OrderAffiliateAttribution | null {
  const clicks = opts.clicks?.length ? parseAffiliateClicks(opts.clicks, opts.now) : []
  if (!opts.couponAffiliate && !clicks.length) return null
  if (!affiliateEnabled(sql)) return null

  let picked: AffiliateForAttribution | null = null
  let source: 'link' | 'coupon' = 'link'
  let couponCode: string | null = null

  if (opts.couponAffiliate) {
    picked = opts.couponAffiliate.aff
    source = 'coupon'
    couponCode = opts.couponAffiliate.couponCode
  } else {
    const days = Number(getSetting(sql, 'shopkit.affiliateDays') || 30)
    const cutoff = opts.now - days * 86_400_000
    // Latest timestamp wins; later entry breaks ties.
    const ordered = clicks
      .map((click, index) => ({ click, index }))
      .sort((a, b) => b.click.at - a.click.at || b.index - a.index)
    for (const { click } of ordered) {
      if (click.at < cutoff) continue
      const candidate = lookupAffiliateForAttribution(sql, click.code)
      if (!candidate || !isAffiliateCodeActive(true, candidate.status, candidate.agreedVersion)) continue
      // Signed in as the affiliate: own link is skipped so an older valid click of someone else still counts.
      if (opts.signedInCustomerId !== null && candidate.customerId === opts.signedInCustomerId) continue
      picked = candidate
      break
    }
  }
  if (!picked) return null

  const buyerEmail = opts.buyerEmail.trim().toLowerCase()
  const buyerPhone = normalizePhoneId(opts.buyerPhone)
  const ownPurchase =
    (opts.signedInCustomerId !== null && picked.customerId === opts.signedInCustomerId) ||
    (picked.email !== '' && buyerEmail !== '' && picked.email === buyerEmail) ||
    (picked.phone !== '' && buyerPhone !== '' && picked.phone === buyerPhone)

  let noCommissionReason: AffiliateNoCommissionReason | null = null
  if (ownPurchase) noCommissionReason = 'own_purchase'
  else if (opts.groupId !== null && !getSetting(sql, 'shopkit.affiliateReseller')) noCommissionReason = 'reseller'

  const rate = Number(getSetting(sql, 'shopkit.affiliateRate') || 10)
  return { affiliateId: picked.id, rate, source, couponCode, noCommissionReason }
}

/** Inserts the order's affiliate attribution row inside the order-creation transaction. */
export function recordOrderAffiliate(
  sql: SqlStorage,
  orderId: number,
  attr: OrderAffiliateAttribution,
  now: number,
): void {
  sql.exec(
    `INSERT INTO shopkit_order_affiliates (order_id, affiliate_id, rate, source, coupon_code, no_commission_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    orderId, attr.affiliateId, attr.rate, attr.source, attr.couponCode, attr.noCommissionReason, now,
  )
  markOrderAffiliatePresent(sql)
}

/** Reads an order's affiliate attribution for admin detail (`orderFor` strips it without `affiliate.view`). */
export function getOrderAffiliateView(sql: SqlStorage, orderId: number): OrderAffiliateView | null {
  const row = sql.exec<{
    code: string
    name: string | null
    customer_code: string | null
    rate: number
    source: 'link' | 'coupon'
    coupon_code: string | null
    no_commission_reason: AffiliateNoCommissionReason | null
  }>(
    `SELECT a.code,
            CASE WHEN c.id IS NULL THEN NULL ELSE trim(c.first_name || ' ' || c.last_name) END AS name,
            c.code AS customer_code,
            oa.rate, oa.source, oa.coupon_code, oa.no_commission_reason
     FROM shopkit_order_affiliates oa
     JOIN shopkit_affiliates a ON a.id = oa.affiliate_id
     LEFT JOIN shopkit_customers c ON c.id = a.customer_id
     WHERE oa.order_id = ?`,
    orderId,
  ).toArray()[0]
  if (!row) return null
  return {
    code: row.code,
    name: row.name,
    customerCode: row.customer_code,
    rate: row.rate,
    source: row.source,
    couponCode: row.coupon_code,
    noCommissionReason: row.no_commission_reason,
  }
}
