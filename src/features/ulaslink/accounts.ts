// Owners' accounts: the super admin adds an owner by email and sends them an activation link (24 hours, single use)
// where they choose their password; the same link resets it later. Owners sign in by email through the starter's
// login (ProjectConfig `login: 'email'`). Runs inside the Durable Object.
import { administrator, emailValue, hashPassword, sessionHash, validPassword } from '@/features/auth/server'
import type { AuthMutationResult } from '@/features/auth/contract'
import type { Owner, OwnerActionResult, OwnersResult } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type UserRow = { id: number; username: string; email: string | null; password_hash: string; role: 'admin' | 'member'; must_change_password: number; active: number; created_at: string }

const TOKEN_LIFETIME = 24 * 60 * 60 * 1000
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const encoder = new TextEncoder()

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)))
const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))

function ownerOf(user: UserRow): Owner {
  return { id: user.id, email: user.email ?? '', role: user.role, must_change_password: user.must_change_password === 1, active: user.active === 1, created_at: user.created_at }
}

/** A new link token and the hash stored for it. */
async function newToken() {
  const raw = randomHex(32)
  return { raw, hash: await digest(raw) }
}

/** Stores a token for `userId`, ending its unused ones. Call inside `transactionSync`. */
function storeToken(sql: SqlStorage, userId: number, hash: string, purpose: 'activation' | 'reset') {
  const now = Date.now()
  sql.exec('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now, userId)
  sql.exec('INSERT INTO auth_tokens (id, user_id, token_hash, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    crypto.randomUUID(), userId, hash, purpose, now + TOKEN_LIFETIME, now)
}

const linkTo = (origin: string, token: string) => new URL(`/activate?token=${token}`, origin).toString()

/** Sets the password through an activation or reset link, and ends the account's sessions. */
export async function activateAccount(storage: Storage, pepper: string, tokenInput: unknown, password: unknown): Promise<AuthMutationResult> {
  if (typeof tokenInput !== 'string' || !/^[a-f0-9]{64}$/.test(tokenInput) || !validPassword(password)) {
    return { error: 'Token tidak valid atau kata sandi tidak memenuhi syarat (8–128 karakter).', status: 400 }
  }
  const tokenHash = await digest(tokenInput)
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const now = Date.now()
    const token = storage.sql.exec<{ id: string; user_id: number; expires_at: number; used_at: number | null }>(
      'SELECT id, user_id, expires_at, used_at FROM auth_tokens WHERE token_hash = ?', tokenHash).toArray()[0]
    if (!token || token.used_at !== null || token.expires_at <= now) {
      return { error: 'Link aktivasi tidak valid atau telah kedaluwarsa.', status: 400 }
    }
    const user = storage.sql.exec<UserRow>('SELECT * FROM users WHERE id = ?', token.user_id).toArray()[0]
    if (!user) return { error: 'Pengguna tidak ditemukan.', status: 404 }
    storage.sql.exec('UPDATE auth_tokens SET used_at = ? WHERE id = ?', now, token.id)
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hash, user.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', user.id)
    return { success: true }
  })
}

export async function listOwners(storage: Storage, token: string | null): Promise<OwnersResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    const owners = storage.sql.exec<UserRow>("SELECT * FROM users WHERE role = 'member' ORDER BY created_at DESC").toArray().map(ownerOf)
    return { owners }
  })
}

const findOwner = (sql: SqlStorage, id: number) => sql.exec<UserRow>("SELECT * FROM users WHERE id = ? AND role = 'member'", id).toArray()[0]

/** The owners page's actions: `create` (an owner and their activation link), `reset` (a new link), `active`, `transfer` (a business to another owner). */
export async function ownerAction(storage: Storage, pepper: string, token: string | null, origin: string, body: unknown): Promise<OwnerActionResult> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Payload tidak valid.', status: 400 }
  const payload = body as Record<string, unknown>
  const action = payload.action
  const tokenHash = await sessionHash(token)

  if (action === 'create') {
    const email = emailValue(payload.email)
    if (!email) return { error: 'Email tidak valid.', status: 400 }
    // Unusable until activated: a password nobody knows.
    const [initialHash, link] = await Promise.all([hashPassword(randomHex(32), pepper), newToken()])
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      if (storage.sql.exec('SELECT id FROM users WHERE email = ?', email).toArray().length) return { error: 'Email sudah digunakan.', status: 409 }
      const owner = storage.sql.exec<UserRow>(`INSERT INTO users (username, email, password_hash, role, must_change_password, active, created_at)
        VALUES (?, ?, ?, 'member', 1, 1, ${NOW}) RETURNING *`, crypto.randomUUID(), email, initialHash).one()
      storeToken(storage.sql, owner.id, link.hash, 'activation')
      return { owner: ownerOf(owner), link: linkTo(origin, link.raw) }
    })
  }

  if (action === 'reset') {
    const userId = Number(payload.userId)
    if (!Number.isSafeInteger(userId) || userId <= 0) return { error: 'User ID tidak valid.', status: 400 }
    const link = await newToken()
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      if (!findOwner(storage.sql, userId)) return { error: 'Pemilik tidak ditemukan.', status: 404 }
      storeToken(storage.sql, userId, link.hash, 'reset')
      return { link: linkTo(origin, link.raw) }
    })
  }

  if (action === 'active') {
    const userId = Number(payload.userId)
    const active = payload.active
    if (!Number.isSafeInteger(userId) || userId <= 0 || typeof active !== 'boolean') return { error: 'Parameter active tidak valid.', status: 400 }
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      if (!findOwner(storage.sql, userId)) return { error: 'Pemilik tidak ditemukan.', status: 404 }
      storage.sql.exec('UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, userId)
      storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', userId)
      return { success: true }
    })
  }

  if (action === 'transfer') {
    const businessId = typeof payload.businessId === 'string' ? payload.businessId : null
    const ownerId = Number(payload.ownerId)
    if (!businessId || !Number.isSafeInteger(ownerId) || ownerId <= 0) return { error: 'Parameter transfer tidak valid.', status: 400 }
    return storage.transactionSync(() => {
      const actor = administrator(storage.sql, tokenHash)
      if ('error' in actor) return actor
      if (!findOwner(storage.sql, ownerId)) return { error: 'Target transfer bukan pemilik yang valid.', status: 400 }
      if (!storage.sql.exec('SELECT id FROM businesses WHERE id = ?', businessId).toArray().length) return { error: 'Bisnis tidak ditemukan.', status: 404 }
      storage.sql.exec('UPDATE businesses SET owner_id = ? WHERE id = ?', ownerId, businessId)
      return { success: true }
    })
  }

  return { error: 'Aksi tidak valid.', status: 400 }
}
