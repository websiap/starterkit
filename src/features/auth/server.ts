import type { AuthError, AuthMutationResult, AuthSessionResult, AuthStatsResult, AuthStatus, AuthUser, AuthUsersResult, OwnerActionResult, UserStats } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type UserRow = {
  id: number
  username: string
  email: string | null
  password_hash: string
  role: 'admin' | 'member'
  must_change_password: number
  active: number
  created_at: string
}

const encoder = new TextEncoder()
const SESSION_LIFETIME = 7 * 24 * 60 * 60 * 1000
const ATTEMPT_WINDOW = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
const unauthorized: AuthError = { error: 'Silakan login.', status: 401 }
const invalidCredentials: AuthError = { error: 'Email atau kata sandi salah.', status: 401 }
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

function publicUser(user: UserRow): AuthUser {
  return {
    id: user.id,
    email: user.email ?? '',
    role: user.role,
    must_change_password: user.must_change_password === 1,
    active: user.active === 1,
    created_at: user.created_at,
  }
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  if (!trimmed || trimmed.length > 254) return null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null
}

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128
}

function validClientKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256
}

function hex(bytes: Uint8Array): string {
  let result = ''
  for (const byte of bytes) result += byte.toString(16).padStart(2, '0')
  return result
}

function randomHex(length: number): string {
  return hex(crypto.getRandomValues(new Uint8Array(length)))
}

async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
}

export function sessionHash(token: string | null): Promise<string | null> {
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? digest(token) : Promise.resolve(null)
}

export const PASSWORD_ITERATIONS = 100_000
const SCHEME = 'pbkdf2-sha256'
const STORED_HASH = /^pbkdf2-sha256\$(\d{1,7})\$([a-f0-9]{32})\$([a-f0-9]{64})$/
const DUMMY_HASH = `${SCHEME}$${PASSWORD_ITERATIONS}$${'0'.repeat(32)}$${'0'.repeat(64)}`

async function derive(password: string, salt: string, iterations: number, pepper: string): Promise<string> {
  if (typeof pepper !== 'string' || pepper.length < 32) throw new Error('AUTH_PEPPER must be set to at least 32 characters.')
  const pepperKey = await crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const peppered = await crypto.subtle.sign('HMAC', pepperKey, encoder.encode(password))
  const key = await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits'])
  const saltBytes = new Uint8Array(salt.match(/../g)!.map(byte => Number.parseInt(byte, 16)))
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' }, key, 256)
  return hex(new Uint8Array(bits))
}

export async function hashPassword(password: string, pepper: string): Promise<string> {
  const salt = randomHex(16)
  return `${SCHEME}$${PASSWORD_ITERATIONS}$${salt}$${await derive(password, salt, PASSWORD_ITERATIONS, pepper)}`
}

export async function verifyPassword(password: string, stored: string, pepper: string): Promise<{ ok: boolean; rehash: boolean }> {
  const parsed = STORED_HASH.exec(stored)
  const valid = parsed !== null && Number(parsed[1]) >= 1 && Number(parsed[1]) <= PASSWORD_ITERATIONS
  const [, iterations, salt, expected] = valid ? parsed : STORED_HASH.exec(DUMMY_HASH)!
  const actual = await derive(password, salt!, Number(iterations), pepper)
  let difference = valid ? 0 : 1
  for (let i = 0; i < 64; i++) difference |= actual.charCodeAt(i) ^ expected!.charCodeAt(i)
  return { ok: difference === 0, rehash: Number(iterations) !== PASSWORD_ITERATIONS }
}

function hasUsers(sql: SqlStorage): boolean {
  return sql.exec<{ id: number }>('SELECT id FROM users LIMIT 1').toArray().length !== 0
}

function sessionUser(sql: SqlStorage, hash: string | null): UserRow | null {
  if (!hash) return null
  return sql.exec<UserRow>(`SELECT users.* FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
    WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ? AND users.active = 1`, hash, Date.now()).toArray()[0] ?? null
}

export function administrator(sql: SqlStorage, hash: string | null): UserRow | AuthError {
  const user = sessionUser(sql, hash)
  if (!user) return unauthorized
  if (user.must_change_password) return { error: 'Ganti kata sandi terlebih dahulu.', status: 403 }
  if (user.role !== 'admin') return { error: 'Hanya admin.', status: 403 }
  return user
}

function reserveAttempt(sql: SqlStorage, email: string, clientKey: string): AuthError | null {
  return reserveAttemptKeys(sql, [`client:${clientKey}`, `email:${email}`])
}

/**
 * Counts one attempt against every key, or answers 429 when any key reached `MAX_ATTEMPTS` within
 * `ATTEMPT_WINDOW`. Call inside `transactionSync`. Also used by the backup password check (`backup:<id>`).
 */
export function reserveAttemptKeys(sql: SqlStorage, keys: string[]): AuthError | null {
  const now = Date.now()
  sql.exec('DELETE FROM auth_attempts WHERE reset_at <= ?', now)
  for (const key of keys) {
    const attempts = sql.exec<{ attempts: number }>('SELECT attempts FROM auth_attempts WHERE key = ?', key).toArray()[0]?.attempts ?? 0
    if (attempts >= MAX_ATTEMPTS) return { error: 'Terlalu banyak percobaan. Coba lagi nanti.', status: 429 }
  }
  for (const key of keys) {
    sql.exec(`INSERT INTO auth_attempts (key, attempts, reset_at) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1`, key, now + ATTEMPT_WINDOW)
  }
  return null
}

function clearAttempts(sql: SqlStorage, email: string, clientKey: string) {
  clearAttemptKeys(sql, [`client:${clientKey}`, `email:${email}`])
}

export function clearAttemptKeys(sql: SqlStorage, keys: string[]) {
  for (const key of keys) sql.exec('DELETE FROM auth_attempts WHERE key = ?', key)
}

function addSession(sql: SqlStorage, userId: number, hash: string) {
  const now = Date.now()
  sql.exec('DELETE FROM auth_sessions WHERE expires_at <= ?', now)
  sql.exec('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hash, userId, now + SESSION_LIFETIME)
}

export async function authStatus(storage: Storage, token: string | null): Promise<AuthStatus> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    return { setup: !hasUsers(storage.sql), user: user ? publicUser(user) : null }
  })
}

export async function register(storage: Storage, pepper: string, emailInput: unknown, password: unknown, clientKey: unknown): Promise<AuthSessionResult> {
  const email = normalizeEmail(emailInput)
  if (!email || !validPassword(password) || !validClientKey(clientKey)) {
    return { error: 'Gunakan email yang valid dan kata sandi 8–128 karakter.', status: 400 }
  }
  const attempt = storage.transactionSync(() => {
    if (hasUsers(storage.sql)) return { error: 'Pendaftaran ditutup.', status: 409 }
    return reserveAttempt(storage.sql, email, clientKey)
  })
  if (attempt) return attempt
  const token = randomHex(32)
  const [hash, tokenHash] = await Promise.all([hashPassword(password, pepper), digest(token)])
  return storage.transactionSync(() => {
    if (hasUsers(storage.sql)) return { error: 'Pendaftaran ditutup.', status: 409 }
    if (storage.sql.exec('SELECT id FROM users WHERE email = ?', email).toArray().length) {
      return { error: 'Email sudah dipakai.', status: 409 }
    }
    const username = crypto.randomUUID()
    const user = storage.sql.exec<UserRow>(`INSERT INTO users (username, email, password_hash, role, must_change_password, active, created_at)
      VALUES (?, ?, ?, 'admin', 0, 1, ${NOW}) RETURNING *`, username, email, hash).one()
    addSession(storage.sql, user.id, tokenHash)
    clearAttempts(storage.sql, email, clientKey)
    return { user: publicUser(user), token }
  })
}

export async function login(storage: Storage, pepper: string, emailInput: unknown, password: unknown, clientKey: unknown): Promise<AuthSessionResult> {
  const email = normalizeEmail(emailInput)
  if (!email || !validPassword(password) || !validClientKey(clientKey)) return invalidCredentials
  const attempt = storage.transactionSync(() => {
    const error = reserveAttempt(storage.sql, email, clientKey)
    if (error) return error
    return { user: storage.sql.exec<UserRow>('SELECT * FROM users WHERE email = ?', email).toArray()[0] ?? null }
  })
  if ('error' in attempt) return attempt
  const user = attempt.user
  const { ok, rehash } = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH, pepper)
  if (!ok || !user || user.active !== 1) return invalidCredentials
  const token = randomHex(32)
  const [tokenHash, upgraded] = await Promise.all([digest(token), rehash ? hashPassword(password, pepper) : null])
  return storage.transactionSync(() => {
    const current = storage.sql.exec<UserRow>('SELECT * FROM users WHERE id = ?', user.id).toArray()[0]
    if (!current || current.active !== 1 || current.password_hash !== user.password_hash) return invalidCredentials
    if (upgraded) storage.sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', upgraded, current.id)
    addSession(storage.sql, current.id, tokenHash)
    clearAttempts(storage.sql, email, clientKey)
    return { user: publicUser(current), token }
  })
}

export async function logout(storage: Storage, token: string | null): Promise<AuthMutationResult> {
  const hash = await sessionHash(token)
  if (hash) storage.sql.exec('DELETE FROM auth_sessions WHERE token_hash = ?', hash)
  return { success: true }
}

export async function changePassword(storage: Storage, pepper: string, token: string | null, currentPassword: unknown, newPassword: unknown): Promise<AuthMutationResult> {
  if (!validPassword(currentPassword) || !validPassword(newPassword)) return { error: 'Kata sandi harus 8–128 karakter.', status: 400 }
  if (currentPassword === newPassword) return { error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.', status: 400 }
  const tokenHash = await sessionHash(token)
  const user = sessionUser(storage.sql, tokenHash)
  if (!user) return unauthorized
  if (!(await verifyPassword(currentPassword, user.password_hash, pepper)).ok) return { error: 'Kata sandi saat ini salah.', status: 400 }
  const hash = await hashPassword(newPassword, pepper)
  return storage.transactionSync(() => {
    const current = sessionUser(storage.sql, tokenHash)
    if (!current || current.id !== user.id || current.password_hash !== user.password_hash) return unauthorized
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hash, current.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', current.id)
    return { success: true }
  })
}

export async function createPasswordToken(storage: Storage, userId: number, purpose: 'activation' | 'reset'): Promise<string> {
  const rawToken = randomHex(32)
  const tokenHash = await digest(rawToken)
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000
  storage.transactionSync(() => {
    storage.sql.exec('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', Date.now(), userId)
    storage.sql.exec('INSERT INTO auth_tokens (id, user_id, token_hash, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(), userId, tokenHash, purpose, expiresAt, Date.now())
  })
  return rawToken
}

export async function activateAccount(storage: Storage, pepper: string, tokenInput: unknown, password: unknown): Promise<AuthMutationResult> {
  if (typeof tokenInput !== 'string' || !/^[a-f0-9]{64}$/.test(tokenInput) || !validPassword(password)) {
    return { error: 'Token tidak valid atau kata sandi tidak memenuhi syarat (8–128 karakter).', status: 400 }
  }
  const tokenHash = await digest(tokenInput)
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const now = Date.now()
    const tokenRow = storage.sql.exec<{ id: string; user_id: number; expires_at: number; used_at: number | null }>(
      'SELECT id, user_id, expires_at, used_at FROM auth_tokens WHERE token_hash = ?', tokenHash).toArray()[0]
    if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= now) {
      return { error: 'Link aktivasi tidak valid atau telah kedaluwarsa.', status: 400 }
    }
    const user = storage.sql.exec<UserRow>('SELECT * FROM users WHERE id = ?', tokenRow.user_id).toArray()[0]
    if (!user) return { error: 'Pengguna tidak ditemukan.', status: 404 }
    storage.sql.exec('UPDATE auth_tokens SET used_at = ? WHERE id = ?', now, tokenRow.id)
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hash, user.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', user.id)
    return { success: true }
  })
}

export async function listOwners(storage: Storage, token: string | null): Promise<AuthUsersResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    const owners = storage.sql.exec<UserRow>(
      "SELECT * FROM users WHERE role = 'member' ORDER BY created_at DESC"
    ).toArray().map(publicUser)
    return { owners }
  })
}

export async function handleOwnerAction(storage: Storage, pepper: string, token: string | null, origin: string, body: unknown): Promise<OwnerActionResult> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Payload tidak valid.', status: 400 }
  const payload = body as Record<string, unknown>
  const action = payload.action
  const tokenHash = await sessionHash(token)
  if (action === 'create') {
    const email = normalizeEmail(payload.email)
    if (!email) return { error: 'Email tidak valid.', status: 400 }
    // Generate dummy secret PBKDF2 hash for activation pending
    const dummySecret = randomHex(32)
    const initialHash = await hashPassword(dummySecret, pepper)
    let createdUser: UserRow | null = null
    const errorResult = storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      if (storage.sql.exec('SELECT id FROM users WHERE email = ?', email).toArray().length) {
        return { error: 'Email sudah digunakan.', status: 409 }
      }
      const username = crypto.randomUUID()
      createdUser = storage.sql.exec<UserRow>(`INSERT INTO users (username, email, password_hash, role, must_change_password, active, created_at)
        VALUES (?, ?, ?, 'member', 1, 1, ${NOW}) RETURNING *`, username, email, initialHash).one()
      return null
    })
    if (errorResult) return errorResult
    const rawToken = await createPasswordToken(storage, createdUser!.id, 'activation')
    const link = new URL(`/activate?token=${rawToken}`, origin).toString()
    return { owner: publicUser(createdUser!), link }
  }

  if (action === 'reset') {
    const userId = Number(payload.userId)
    if (!Number.isSafeInteger(userId) || userId <= 0) return { error: 'User ID tidak valid.', status: 400 }
    let validOwner = false
    const errorResult = storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      const owner = storage.sql.exec<UserRow>("SELECT * FROM users WHERE id = ? AND role = 'member'", userId).toArray()[0]
      if (!owner) return { error: 'Pemilik tidak ditemukan.', status: 404 }
      validOwner = true
      return null
    })
    if (errorResult) return errorResult
    if (!validOwner) return { error: 'Pemilik tidak ditemukan.', status: 404 }
    const rawToken = await createPasswordToken(storage, userId, 'reset')
    const link = new URL(`/activate?token=${rawToken}`, origin).toString()
    return { link }
  }

  if (action === 'active') {
    const userId = Number(payload.userId)
    const active = payload.active
    if (!Number.isSafeInteger(userId) || userId <= 0 || typeof active !== 'boolean') {
      return { error: 'Parameter active tidak valid.', status: 400 }
    }
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      const owner = storage.sql.exec<UserRow>("SELECT * FROM users WHERE id = ? AND role = 'member'", userId).toArray()[0]
      if (!owner) return { error: 'Pemilik tidak ditemukan.', status: 404 }
      storage.sql.exec('UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, userId)
      storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', userId)
      return { success: true }
    })
  }

  if (action === 'transfer') {
    const businessId = typeof payload.businessId === 'string' ? payload.businessId : null
    const ownerId = Number(payload.ownerId)
    if (!businessId || !Number.isSafeInteger(ownerId) || ownerId <= 0) {
      return { error: 'Parameter transfer tidak valid.', status: 400 }
    }
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      const targetOwner = storage.sql.exec<UserRow>("SELECT * FROM users WHERE id = ? AND role = 'member'", ownerId).toArray()[0]
      if (!targetOwner) return { error: 'Target transfer bukan pemilik yang valid.', status: 400 }
      const biz = storage.sql.exec<{ id: string }>('SELECT id FROM businesses WHERE id = ?', businessId).toArray()[0]
      if (!biz) return { error: 'Bisnis tidak ditemukan.', status: 404 }
      storage.sql.exec('UPDATE businesses SET owner_id = ? WHERE id = ?', ownerId, businessId)
      return { success: true }
    })
  }

  return { error: 'Aksi tidak valid.', status: 400 }
}

export async function userStats(storage: Storage, token: string | null): Promise<AuthStatsResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    return storage.sql.exec<UserStats>(`SELECT count(*) AS total, coalesce(sum(role = 'admin'), 0) AS admins,
      coalesce(sum(active = 0), 0) AS inactive, coalesce(sum(must_change_password = 1), 0) AS mustChange FROM users`).one()
  })
}

export async function recoverAdmin(storage: Storage, pepper: string, emailInput: unknown, password: unknown): Promise<AuthMutationResult> {
  const email = normalizeEmail(emailInput)
  if (!email || !validPassword(password)) return { error: 'Isi email admin yang sudah ada dan password 8–128 karakter.', status: 400 }
  const existing = storage.sql.exec<UserRow>("SELECT * FROM users WHERE email = ? AND role = 'admin'", email).toArray()[0]
  if (!existing) return { error: 'Admin tidak ditemukan.', status: 404 }
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const user = storage.sql.exec<UserRow>("SELECT * FROM users WHERE email = ? AND role = 'admin'", email).toArray()[0]
    if (!user) return { error: 'Admin tidak ditemukan.', status: 404 }
    storage.sql.exec('UPDATE users SET password_hash = ?, active = 1, must_change_password = 1 WHERE id = ?', hash, user.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', user.id)
    clearAttempts(storage.sql, email, '')
    return { success: true }
  })
}
