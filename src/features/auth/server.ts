import type { AuthError, AuthMutationResult, AuthSessionResult, AuthStatus, AuthUser, AuthUserResult, AuthUsersResult, CreateUserInput, UpdateUserInput } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type UserRow = Omit<AuthUser, 'must_change_password' | 'active'> & { must_change_password: number; active: number }
type Credentials = UserRow & { password_hash: string; password_salt: string }

const encoder = new TextEncoder()
const SESSION_LIFETIME = 7 * 24 * 60 * 60 * 1000
const ATTEMPT_WINDOW = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
const unauthorized: AuthError = { error: 'Authentication required.', status: 401 }
const invalidCredentials: AuthError = { error: 'Invalid username or password.', status: 401 }

function publicUser(user: UserRow): AuthUser {
  return { id: user.id, username: user.username, role: user.role, must_change_password: user.must_change_password === 1, active: user.active === 1 }
}

function usernameValue(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null
  const username = value.trim().toLowerCase()
  return /^[a-z0-9_-]{3,40}$/.test(username) ? username : null
}

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 12 && value.length <= 128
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

function sessionHash(token: string | null): Promise<string | null> {
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? digest(token) : Promise.resolve(null)
}

async function passwordHash(password: string, salt: string): Promise<string> {
  const saltBytes = new Uint8Array(salt.length / 2)
  for (let i = 0; i < saltBytes.length; i++) saltBytes[i] = Number.parseInt(salt.slice(i * 2, i * 2 + 2), 16)
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 600000, hash: 'SHA-256' }, key, 256)
  return hex(new Uint8Array(bits))
}

function equalHash(left: string, right: string): boolean {
  let difference = left.length ^ right.length
  for (let i = 0; i < 64; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return difference === 0
}

function hasUsers(sql: SqlStorage): boolean {
  return sql.exec<{ id: number }>('SELECT id FROM users LIMIT 1').toArray().length !== 0
}

function sessionUser(sql: SqlStorage, hash: string | null): Credentials | null {
  if (!hash) return null
  return sql.exec<Credentials>(`SELECT users.* FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
    WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ? AND users.active = 1`, hash, Date.now()).toArray()[0] ?? null
}

function administrator(sql: SqlStorage, hash: string | null): Credentials | AuthError {
  const user = sessionUser(sql, hash)
  if (!user) return unauthorized
  if (user.must_change_password) return { error: 'Change your password before continuing.', status: 403 }
  if (user.role !== 'admin') return { error: 'Administrator access required.', status: 403 }
  return user
}

function reserveAttempt(sql: SqlStorage, username: string, clientKey: string): AuthError | null {
  const now = Date.now()
  sql.exec('DELETE FROM auth_attempts WHERE reset_at <= ?', now)
  const keys = [`client:${clientKey}`, `username:${username}`]
  for (const key of keys) {
    const attempts = sql.exec<{ attempts: number }>('SELECT attempts FROM auth_attempts WHERE key = ?', key).toArray()[0]?.attempts ?? 0
    if (attempts >= MAX_ATTEMPTS) return { error: 'Too many attempts. Try again later.', status: 429 }
  }
  for (const key of keys) {
    sql.exec(`INSERT INTO auth_attempts (key, attempts, reset_at) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1`, key, now + ATTEMPT_WINDOW)
  }
  return null
}

function clearAttempts(sql: SqlStorage, username: string, clientKey: string) {
  sql.exec('DELETE FROM auth_attempts WHERE key IN (?, ?)', `client:${clientKey}`, `username:${username}`)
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

export async function register(storage: Storage, usernameInput: unknown, password: unknown, clientKey: unknown): Promise<AuthSessionResult> {
  const username = usernameValue(usernameInput)
  if (!username || !validPassword(password) || !validClientKey(clientKey)) return { error: 'Use a 3–40 character username and a 12–128 character password.', status: 400 }
  const attempt = storage.transactionSync(() => {
    if (hasUsers(storage.sql)) return { error: 'Registration is closed.', status: 409 }
    return reserveAttempt(storage.sql, username, clientKey)
  })
  if (attempt) return attempt
  const salt = randomHex(16)
  const token = randomHex(32)
  const [hash, tokenHash] = await Promise.all([passwordHash(password, salt), digest(token)])
  return storage.transactionSync(() => {
    if (hasUsers(storage.sql)) return { error: 'Registration is closed.', status: 409 }
    const user = storage.sql.exec<Credentials>(`INSERT INTO users (username, password_hash, password_salt, role, must_change_password, active)
      VALUES (?, ?, ?, 'admin', 0, 1) RETURNING *`, username, hash, salt).one()
    addSession(storage.sql, user.id, tokenHash)
    clearAttempts(storage.sql, username, clientKey)
    return { user: publicUser(user), token }
  })
}

export async function login(storage: Storage, usernameInput: unknown, password: unknown, clientKey: unknown): Promise<AuthSessionResult> {
  const username = usernameValue(usernameInput)
  if (!username || !validPassword(password) || !validClientKey(clientKey)) return { error: 'Invalid username or password format.', status: 400 }
  const attempt = storage.transactionSync(() => {
    const error = reserveAttempt(storage.sql, username, clientKey)
    if (error) return error
    return { user: storage.sql.exec<Credentials>('SELECT * FROM users WHERE username = ?', username).toArray()[0] ?? null }
  })
  if ('error' in attempt) return attempt
  const user = attempt.user
  // Unknown and disabled accounts perform the same password derivation as existing accounts.
  const hash = await passwordHash(password, user?.password_salt ?? '00000000000000000000000000000000')
  const matches = equalHash(hash, user?.password_hash ?? '0000000000000000000000000000000000000000000000000000000000000000')
  if (!matches || !user || user.active !== 1) return invalidCredentials
  const token = randomHex(32)
  const tokenHash = await digest(token)
  return storage.transactionSync(() => {
    const current = storage.sql.exec<Credentials>('SELECT * FROM users WHERE id = ?', user.id).toArray()[0]
    if (!current || current.active !== 1 || current.password_hash !== user.password_hash || current.password_salt !== user.password_salt) return invalidCredentials
    addSession(storage.sql, current.id, tokenHash)
    clearAttempts(storage.sql, username, clientKey)
    return { user: publicUser(current), token }
  })
}

export async function logout(storage: Storage, token: string | null): Promise<AuthMutationResult> {
  const hash = await sessionHash(token)
  if (hash) storage.sql.exec('DELETE FROM auth_sessions WHERE token_hash = ?', hash)
  return { success: true }
}

export async function changePassword(storage: Storage, token: string | null, currentPassword: unknown, newPassword: unknown): Promise<AuthMutationResult> {
  if (!validPassword(currentPassword) || !validPassword(newPassword)) return { error: 'Passwords must contain 12–128 characters.', status: 400 }
  if (currentPassword === newPassword) return { error: 'Choose a different password.', status: 400 }
  const tokenHash = await sessionHash(token)
  const user = sessionUser(storage.sql, tokenHash)
  if (!user) return unauthorized
  const currentHash = await passwordHash(currentPassword, user.password_salt)
  if (!equalHash(currentHash, user.password_hash)) return { error: 'Current password is incorrect.', status: 400 }
  const salt = randomHex(16)
  const hash = await passwordHash(newPassword, salt)
  return storage.transactionSync(() => {
    const current = sessionUser(storage.sql, tokenHash)
    if (!current || current.id !== user.id || current.password_hash !== user.password_hash || current.password_salt !== user.password_salt) return unauthorized
    storage.sql.exec('UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0 WHERE id = ?', hash, salt, current.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', current.id)
    return { success: true }
  })
}

export async function listUsers(storage: Storage, token: string | null): Promise<AuthUsersResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    const users = storage.sql.exec<UserRow>('SELECT id, username, role, must_change_password, active FROM users ORDER BY username, id').toArray().map(publicUser)
    return { users }
  })
}

function createInput(value: unknown): CreateUserInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  const username = usernameValue(input.username)
  if (!username || !validPassword(input.password) || (input.role !== 'admin' && input.role !== 'editor')) return null
  return { username, password: input.password, role: input.role }
}

export async function createUser(storage: Storage, token: string | null, value: unknown): Promise<AuthUserResult> {
  const input = createInput(value)
  if (!input) return { error: 'Provide a valid username, 12–128 character password, and admin or editor role.', status: 400 }
  const tokenHash = await sessionHash(token)
  const actor = administrator(storage.sql, tokenHash)
  if ('error' in actor) return actor
  const salt = randomHex(16)
  const hash = await passwordHash(input.password, salt)
  return storage.transactionSync(() => {
    const currentActor = administrator(storage.sql, tokenHash)
    if ('error' in currentActor) return currentActor
    if (storage.sql.exec('SELECT id FROM users WHERE username = ?', input.username).toArray().length) return { error: 'Username is already in use.', status: 409 }
    const user = storage.sql.exec<Credentials>(`INSERT INTO users (username, password_hash, password_salt, role, must_change_password, active)
      VALUES (?, ?, ?, ?, 1, 1) RETURNING *`, input.username, hash, salt, input.role).one()
    return { user: publicUser(user) }
  })
}

function updateInput(value: unknown): UpdateUserInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  const keys = Object.keys(input)
  if (!keys.length || keys.some(key => key !== 'role' && key !== 'active' && key !== 'password')) return null
  const result: UpdateUserInput = {}
  if ('role' in input) {
    if (input.role !== 'admin' && input.role !== 'editor') return null
    result.role = input.role
  }
  if ('active' in input) {
    if (typeof input.active !== 'boolean') return null
    result.active = input.active
  }
  if ('password' in input) {
    if (!validPassword(input.password)) return null
    result.password = input.password
  }
  return result
}

export async function updateUser(storage: Storage, token: string | null, id: unknown, value: unknown): Promise<AuthMutationResult> {
  const input = updateInput(value)
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !input) return { error: 'Provide a valid user ID and user changes.', status: 400 }
  const tokenHash = await sessionHash(token)
  const actor = administrator(storage.sql, tokenHash)
  if ('error' in actor) return actor
  const salt = input.password !== undefined ? randomHex(16) : null
  const hash = input.password !== undefined && salt ? await passwordHash(input.password, salt) : null
  return storage.transactionSync(() => {
    const currentActor = administrator(storage.sql, tokenHash)
    if ('error' in currentActor) return currentActor
    const user = storage.sql.exec<Credentials>('SELECT * FROM users WHERE id = ?', id).toArray()[0]
    if (!user) return { error: 'User not found.', status: 404 }
    const role = input.role ?? user.role
    const active = input.active === undefined ? user.active : Number(input.active)
    if (user.role === 'admin' && user.active === 1 && (role !== 'admin' || active !== 1)) {
      const admins = storage.sql.exec<{ count: number }>("SELECT count(*) AS count FROM users WHERE role = 'admin' AND active = 1").one().count
      if (admins <= 1) return { error: 'The last active administrator cannot be disabled or demoted.', status: 409 }
    }
    storage.sql.exec(`UPDATE users SET role = ?, active = ?, password_hash = ?, password_salt = ?, must_change_password = ? WHERE id = ?`,
      role, active, hash ?? user.password_hash, salt ?? user.password_salt, hash ? 1 : user.must_change_password, id)
    if (role !== user.role || active !== 1 || hash) storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', id)
    return { success: true }
  })
}

export async function recoverAdmin(storage: Storage, usernameInput: unknown, password: unknown): Promise<AuthMutationResult> {
  const username = usernameValue(usernameInput)
  if (!username || !validPassword(password)) return { error: 'Provide an existing administrator username and a 12–128 character password.', status: 400 }
  const existing = storage.sql.exec<Credentials>("SELECT * FROM users WHERE username = ? AND role = 'admin'", username).toArray()[0]
  if (!existing) return { error: 'Existing administrator not found.', status: 404 }
  const salt = randomHex(16)
  const hash = await passwordHash(password, salt)
  return storage.transactionSync(() => {
    const user = storage.sql.exec<Credentials>("SELECT * FROM users WHERE username = ? AND role = 'admin'", username).toArray()[0]
    if (!user) return { error: 'Existing administrator not found.', status: 404 }
    storage.sql.exec('UPDATE users SET password_hash = ?, password_salt = ?, active = 1, must_change_password = 1 WHERE id = ?', hash, salt, user.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', user.id)
    clearAttempts(storage.sql, username, '')
    return { success: true }
  })
}
