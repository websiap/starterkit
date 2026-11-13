import type { Business, BusinessWithStats, CreateBusinessInput, QrLookupResult, ScanStats, UpdateBusinessInput } from './contract'
import { sessionHash } from '@/features/auth/server'
import { verifyQrCode } from './qr'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

type UserSession = {
  id: number
  role: 'admin' | 'member'
  active: number
  must_change_password: number
}

function sessionUser(sql: SqlStorage, hash: string | null): UserSession | null {
  if (!hash) return null
  return sql.exec<UserSession>(`SELECT users.id, users.role, users.active, users.must_change_password
    FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
    WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ? AND users.active = 1`, hash, Date.now()).toArray()[0] ?? null
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

export function normalizeWhatsapp(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!/^\+?[0-9][0-9\s()-]*$/.test(trimmed)) return undefined
  const normalized = trimmed.replace(/[^0-9]/g, '')
  const canonical = normalized.startsWith('0') ? `62${normalized.slice(1)}` : normalized
  return canonical.length >= 8 && canonical.length <= 15 ? canonical : undefined
}

export function normalizeWebsite(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? trimmed : undefined
  } catch {
    return undefined
  }
}

export function normalizeReviewUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:' ? trimmed : undefined
  } catch {
    return undefined
  }
}

function generateUniqueSlug(sql: SqlStorage, name: string): string {
  const base = slugify(name) || 'bisnis'
  let slug = base
  let n = 1
  while (sql.exec('SELECT 1 FROM businesses WHERE slug = ?', slug).toArray().length > 0) {
    n += 1
    slug = `${base}-${n}`
  }
  return slug
}

function getScanStatsMap(sql: SqlStorage, businessIds: string[]): Map<string, ScanStats> {
  const map = new Map<string, ScanStats>()
  if (businessIds.length === 0) return map
  const placeholders = businessIds.map(() => '?').join(', ')
  const results = sql.exec<{ business_id: string; count: number; last_scan: string | null }>(
    `SELECT business_id, COUNT(*) AS count, MAX(created_at) AS last_scan FROM scan_events WHERE business_id IN (${placeholders}) GROUP BY business_id`,
    ...businessIds
  ).toArray()
  for (const row of results) {
    map.set(row.business_id, { count: row.count, lastScan: row.last_scan })
  }
  return map
}

export async function listAuthorizedBusinesses(storage: Storage, token: string | null): Promise<BusinessWithStats[] | { error: string; status: number }> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const businesses = user.role === 'admin'
      ? storage.sql.exec<Business>('SELECT * FROM businesses ORDER BY created_at DESC').toArray()
      : storage.sql.exec<Business>('SELECT * FROM businesses WHERE owner_id = ? ORDER BY created_at DESC', user.id).toArray()
    const statsMap = getScanStatsMap(storage.sql, businesses.map(b => b.id))
    return businesses.map(b => {
      const stats = statsMap.get(b.id) ?? { count: 0, lastScan: null }
      return {
        ...b,
        scan_count: stats.count,
        last_scan: stats.lastScan,
      }
    })
  })
}

export async function getAuthorizedBusiness(storage: Storage, token: string | null, id: string): Promise<Business | null | { error: string; status: number }> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const row = user.role === 'admin'
      ? storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ?', id).toArray()[0]
      : storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ? AND owner_id = ?', id, user.id).toArray()[0]
    return row ?? null
  })
}

export async function createBusiness(storage: Storage, token: string | null, input: CreateBusinessInput): Promise<Business | { error: string; status: number }> {
  const hash = await sessionHash(token)
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const googleReviewUrl = normalizeReviewUrl(input.googleReviewUrl)
  const whatsappContact = normalizeWhatsapp(input.whatsappContact)
  const website = normalizeWebsite(input.website)
  const ratingThreshold = input.ratingThreshold ?? 4
  const gatingEnabled = input.gatingEnabled ? 1 : 0
  const qrCode = typeof input.qrCode === 'string' ? input.qrCode.trim() : null

  if (!name || !googleReviewUrl || !whatsappContact) {
    return { error: 'Nama, URL review Google yang valid, dan nomor WhatsApp wajib diisi.', status: 400 }
  }
  if (!Number.isInteger(ratingThreshold) || ratingThreshold < 1 || ratingThreshold > 5) {
    return { error: 'Rating threshold harus antara 1 dan 5.', status: 400 }
  }
  if (input.website !== undefined && website === undefined) {
    return { error: 'URL website tidak valid.', status: 400 }
  }

  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    if (qrCode) {
      const claimed = storage.sql.exec<{ id: string }>('SELECT id FROM businesses WHERE qr_code = ?', qrCode).toArray()[0]
      if (claimed) return { error: 'Kode QR sudah terdaftar.', status: 409 }
    }
    const id = crypto.randomUUID()
    const slug = generateUniqueSlug(storage.sql, name)
    const now = new Date().toISOString()
    const created = storage.sql.exec<Business>(`INSERT INTO businesses (id, slug, name, google_review_url, rating_threshold, gating_enabled, owner_id, whatsapp_contact, website, qr_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      id, slug, name, googleReviewUrl, ratingThreshold, gatingEnabled, user.id, whatsappContact, website ?? null, qrCode, now).one()
    return created
  })
}

export async function updateAuthorizedBusiness(storage: Storage, token: string | null, id: string, input: UpdateBusinessInput): Promise<Business | { error: string; status: number }> {
  const hash = await sessionHash(token)
  const updates: string[] = []
  const values: unknown[] = []

  if (input.name !== undefined) {
    const name = input.name.trim()
    if (!name) return { error: 'Nama tidak boleh kosong.', status: 400 }
    updates.push('name = ?')
    values.push(name)
  }
  if (input.googleReviewUrl !== undefined) {
    const url = normalizeReviewUrl(input.googleReviewUrl)
    if (!url) return { error: 'URL review Google tidak valid.', status: 400 }
    updates.push('google_review_url = ?')
    values.push(url)
  }
  if (input.ratingThreshold !== undefined) {
    if (!Number.isInteger(input.ratingThreshold) || input.ratingThreshold < 1 || input.ratingThreshold > 5) {
      return { error: 'Rating threshold harus antara 1 dan 5.', status: 400 }
    }
    updates.push('rating_threshold = ?')
    values.push(input.ratingThreshold)
  }
  if (input.gatingEnabled !== undefined) {
    updates.push('gating_enabled = ?')
    values.push(input.gatingEnabled ? 1 : 0)
  }
  if (input.whatsappContact !== undefined) {
    const wa = normalizeWhatsapp(input.whatsappContact)
    if (!wa) return { error: 'Nomor WhatsApp tidak valid.', status: 400 }
    updates.push('whatsapp_contact = ?')
    values.push(wa)
  }
  if (input.website !== undefined) {
    const web = normalizeWebsite(input.website)
    if (input.website !== null && input.website !== '' && web === undefined) {
      return { error: 'URL website tidak valid.', status: 400 }
    }
    updates.push('website = ?')
    values.push(web ?? null)
  }

  if (updates.length === 0) {
    const existing = await getAuthorizedBusiness(storage, token, id)
    if (existing && !('error' in existing)) return existing
    return { error: 'Bisnis tidak ditemukan.', status: 404 }
  }

  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const existing = user.role === 'admin'
      ? storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ?', id).toArray()[0]
      : storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ? AND owner_id = ?', id, user.id).toArray()[0]
    if (!existing) return { error: 'Bisnis tidak ditemukan.', status: 404 }
    values.push(id)
    storage.sql.exec(`UPDATE businesses SET ${updates.join(', ')} WHERE id = ?`, ...values)
    return storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ?', id).one()
  })
}

export async function deleteAuthorizedBusiness(storage: Storage, token: string | null, id: string): Promise<{ success: true } | { error: string; status: number }> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const existing = user.role === 'admin'
      ? storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ?', id).toArray()[0]
      : storage.sql.exec<Business>('SELECT * FROM businesses WHERE id = ? AND owner_id = ?', id, user.id).toArray()[0]
    if (!existing) return { error: 'Bisnis tidak ditemukan.', status: 404 }
    storage.sql.exec('DELETE FROM businesses WHERE id = ?', id)
    return { success: true }
  })
}

export async function lookupQrCode(storage: Storage, qrSecret: string, token: string | null, rawCode: unknown): Promise<QrLookupResult | { error: string; status: number }> {
  // RPC does not check types: a missing code answers 400 instead of throwing inside the Durable Object.
  if (typeof rawCode !== 'string') return { error: 'Kode QR tidak valid.', status: 400 }
  let code = rawCode.trim()
  try {
    if (code.startsWith('http://') || code.startsWith('https://')) {
      const url = new URL(code)
      const parts = url.pathname.split('/')
      const qIdx = parts.indexOf('q')
      if (qIdx !== -1 && parts[qIdx + 1]) code = parts[qIdx + 1]
    }
  } catch {
    // raw code
  }
  const id = await verifyQrCode(code, qrSecret)
  if (!id) return { error: 'Kode QR tidak valid.', status: 400 }

  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const business = storage.sql.exec<Business>('SELECT * FROM businesses WHERE qr_code = ?', code).toArray()[0]
    if (!business) return { activated: false }
    const authorized = user.role === 'admin' || business.owner_id === user.id
    if (authorized) return { activated: true, id: business.id, name: business.name }
    return { activated: true, authorized: false }
  })
}

export async function getBusinessByQrCode(storage: Storage, qrCode: string): Promise<Business | null> {
  return storage.sql.exec<Business>('SELECT * FROM businesses WHERE qr_code = ?', qrCode).toArray()[0] ?? null
}

export async function getBusinessBySlug(storage: Storage, slug: string): Promise<Business | null> {
  return storage.sql.exec<Business>('SELECT * FROM businesses WHERE slug = ?', slug).toArray()[0] ?? null
}

export async function recordScan(storage: Storage, businessId: string): Promise<void> {
  const now = new Date().toISOString()
  storage.sql.exec('INSERT INTO scan_events (business_id, created_at) VALUES (?, ?)', businessId, now)
}
