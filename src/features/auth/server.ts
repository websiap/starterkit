import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { applyFilter } from '@/server/filters'
import { LOGIN, LOGIN_LABEL, LOGIN_WORD, NORMALIZE_USERNAME, PASSWORD_MIN, PROJECT, pinOf, roleLabel, roleTitle, secretLabel, secretWord, sessionDays, you } from '@/app.config'
import { DELETE_WORD, NO_OWN_PASSWORD } from './contract'
import type { AuthError, AuthRole, AuthMutationResult, AuthSessionResult, AuthStatsResult, AuthUser, AuthUserResult, AuthUsersResult, CreateGoogleUserInput, CreateUserInput, DeleteAccountResult, SessionStatus, UpdateUserInput, UserStats } from './contract'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
// `email` is a project's login identifier; profile_email stores Google's verified contact email separately.
type UserRow = Omit<AuthUser, 'must_change_password' | 'active' | 'email' | 'has_password' | 'google_waiting'> & { must_change_password: number; active: number; display_name_custom: number; profile_email: string; email?: string | null; password_hash?: string; google_waiting?: string | null }
type Credentials = UserRow & { password_hash: string }

/**
 * The `password_hash` of an account without a password: no password matches it, and the account's screens offer none.
 * For Google accounts, and for plugins that sign people in without a password (`insertAccount`).
 */
export const NO_PASSWORD = '!google-oauth-only'

const encoder = new TextEncoder()
const sessionLifetime = () => sessionDays() * 24 * 60 * 60 * 1000
const ATTEMPT_WINDOW = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
/**
 * Failed logins one account name takes within `ATTEMPT_WINDOW` from all clients together. Higher than `MAX_ATTEMPTS`
 * (which already limits each client) so that a few failures from elsewhere cannot lock the owner out; it still caps
 * guesses spread over many addresses.
 */
const MAX_NAME_ATTEMPTS = 50
/** The same with member PINs (ProjectConfig `memberPin`), which have far fewer values. For every name, so the limit does not tell a member from an admin. */
const MAX_NAME_ATTEMPTS_PIN = 10
const GOOGLE_FLOW_LIFETIME = 10 * 60 * 1000
const BY_EMAIL = LOGIN === 'email'
/** The column an account signs in with. */
const NAME = BY_EMAIL ? 'email' : 'username'
const NAME_LABEL = LOGIN_LABEL
/** The field named inside a sentence: `email`, `username`, or the project's label. */
const NAME_WORD = BY_EMAIL ? t('email') : PROJECT.username?.label ? LOGIN_WORD : t('username')
const PASSWORD_RULE = t('{passwordMin}–128 karakter', { passwordMin: PASSWORD_MIN })
const unauthorized: AuthError = { error: t('Silakan login.'), status: 401 }
const invalidCredentials = (): AuthError => ({ error: pinOf('member') ? t('{nameLabel}, PIN, atau kata sandi salah.', { nameLabel: NAME_LABEL }) : t('{nameLabel} atau kata sandi salah.', { nameLabel: NAME_LABEL }), status: 401 })
const registrationClosed = (): AuthError => ({ error: t('Pendaftaran ditutup. Hubungi {admin} untuk membuat akun.', { admin: roleLabel('admin') }), status: 409, code: 'registration_closed' })
const passwordDisabled = (): AuthError => ({ error: t('Pengguna harus masuk dengan Google. Kata sandi hanya untuk {admin}.', { admin: roleLabel('admin') }), status: 403 })
const wrongSetupCode: AuthError = { error: t('Kode setup salah.'), status: 403 }
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const usernameTaken: AuthError = { error: t('{nameLabel} sudah dipakai.', { nameLabel: NAME_LABEL }), status: 409 }

/** The name an account signs in with: its username, or its email when the project signs in by email. */
export function accountName(user: { username: string; email?: string | null }): string {
  return BY_EMAIL ? user.email ?? '' : user.username
}

function publicUser(user: UserRow, passwordEnabled = true): AuthUser {
  const email = user.google_waiting || user.profile_email || user.email
  return { id: user.id, username: accountName(user), ...(user.password_hash !== undefined ? { has_password: user.password_hash !== NO_PASSWORD } : {}), ...(user.display_name ? { display_name: user.display_name } : {}), ...(user.avatar_url ? { avatar_url: user.avatar_url } : {}), ...(email ? { email } : {}), role: user.role, must_change_password: passwordEnabled && user.must_change_password === 1, active: user.active === 1, created_at: user.created_at, ...(user.google_waiting ? { google_waiting: true } : {}) }
}

/** A valid username, lowercased, or null. For plugins that create accounts. */
export function usernameValue(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 80) return null
  const username = value.trim().toLowerCase()
  return /^[a-z0-9_-]{3,40}$/.test(username) ? username : null
}

/** A valid email, trimmed and lowercased, or null. */
export function emailValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

/**
 * The name an account signs in with (a username, or an email when the project signs in by email), normalized, or null.
 * A typed username goes through ProjectConfig `username.normalize` first.
 */
export function loginValue(value: unknown, normalize = NORMALIZE_USERNAME): string | null {
  if (BY_EMAIL) return emailValue(value)
  if (normalize && typeof value === 'string' && value.length <= 80) value = normalize(value)
  return usernameValue(value)
}

/** Whether a new password is acceptable (`passwordMinLength`, 12 by default, to 128 characters). */
export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= PASSWORD_MIN && value.length <= 128
}

/** Whether `value` may be the new password of an account with `role`: a PIN for a member with ProjectConfig `memberPin`, else `validPassword`. Plugins that add accounts may use it. */
export function validSecret(value: unknown, role: AuthRole): value is string {
  const pin = pinOf(role)
  return pin ? typeof value === 'string' && value.length === pin && /^[0-9]+$/.test(value) : validPassword(value)
}

/** The rule of `validSecret` inside a sentence: "kata sandi 12–128 karakter" or "PIN 6 angka". */
const secretRule = (role: AuthRole) => pinOf(role) ? t('PIN {digits} angka', { digits: pinOf(role)! }) : t('kata sandi {passwordRule}', { passwordRule: PASSWORD_RULE })

/** A display name, trimmed, or null when it is not text of at most 200 characters without control characters. May be empty. */
function displayName(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length <= 200 && !/[\x00-\x1f\x7f-\x9f]/.test(value) ? value.trim() : null
}

/** A password typed to sign in (or as the current one). Projects may accept other lengths (filter `auth.loginPasswordValid`). */
function plausiblePassword(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && applyFilter('auth.loginPasswordValid', validPassword(value) || validSecret(value, 'member'), value)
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

// Cloudflare Workers production rejects PBKDF2 above 100,000 iterations (local workerd does not).
export const PASSWORD_ITERATIONS = 100_000
const SCHEME = 'pbkdf2-sha256'
const STORED_HASH = /^pbkdf2-sha256\$(\d{1,7})\$([a-f0-9]{32})\$([a-f0-9]{64})$/
// Unknown accounts verify against this value so every login performs one full derivation.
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

/** Returns `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>` for a new random salt. */
export async function hashPassword(password: string, pepper: string): Promise<string> {
  const salt = randomHex(16)
  return `${SCHEME}$${PASSWORD_ITERATIONS}$${salt}$${await derive(password, salt, PASSWORD_ITERATIONS, pepper)}`
}

/** Checks a password against a stored hash. `rehash` is true when the stored parameters are outdated. */
export async function verifyPassword(password: string, stored: string, pepper: string): Promise<{ ok: boolean; rehash: boolean }> {
  // Another format a project accepts (filter `auth.passwordVerifiers`): replaced by the starter's hash after login.
  const other = applyFilter('auth.passwordVerifiers', []).find(verifier => verifier.matches(stored))
  if (other) return { ok: await other.verify(password, stored).catch(() => false), rehash: true }
  const parsed = STORED_HASH.exec(stored)
  const valid = parsed !== null && Number(parsed[1]) >= 1 && Number(parsed[1]) <= PASSWORD_ITERATIONS
  const [, iterations, salt, expected] = valid ? parsed : STORED_HASH.exec(DUMMY_HASH)!
  const actual = await derive(password, salt!, Number(iterations), pepper)
  let difference = valid ? 0 : 1
  for (let i = 0; i < 64; i++) difference |= actual.charCodeAt(i) ^ expected!.charCodeAt(i)
  return { ok: difference === 0, rehash: Number(iterations) !== PASSWORD_ITERATIONS }
}

function passwordAllowed(sql: SqlStorage, role: AuthUser['role']): boolean {
  return role === 'admin' || getSetting(sql, 'auth.loginMode') !== 'google-only'
}

function hasUsers(sql: SqlStorage): boolean {
  return sql.exec<{ id: number }>('SELECT id FROM users LIMIT 1').toArray().length !== 0
}

/** The active account behind a session hash, or null. Call inside `transactionSync`. Also used by features/mcp to bind a consent to the browser session. */
export function sessionUser(sql: SqlStorage, hash: string | null): Credentials | null {
  if (!hash) return null
  return sql.exec<Credentials>(`SELECT users.* FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
    WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ? AND users.active = 1`, hash, Date.now()).toArray()[0] ?? null
}

/**
 * An active account by id, as `authStatus` shows it to the browser, with its stored password hash. For access
 * delegated outside a browser session (features/mcp): the hash only feeds a binding fingerprint and is never sent out.
 */
export function activeAccount(sql: SqlStorage, id: number): { user: AuthUser; passwordHash: string } | null {
  const row = sql.exec<Credentials>('SELECT * FROM users WHERE id = ? AND active = 1', id).toArray()[0]
  return row ? { user: publicUser(row, passwordAllowed(sql, row.role)), passwordHash: row.password_hash } : null
}

/** The signed-in admin for a session hash, or the error to return. Call inside `transactionSync`. */
export function administrator(sql: SqlStorage, hash: string | null): Credentials | AuthError {
  const user = sessionUser(sql, hash)
  if (!user) return unauthorized
  if (user.must_change_password) return { error: t('Ganti kata sandi terlebih dahulu.'), status: 403 }
  if (user.role !== 'admin') return { error: t('Hanya {admin}.', { admin: roleLabel('admin') }), status: 403 }
  return user
}

/** Attempts at the signed-in person's own password, wherever it is asked: one count per session. */
const ownPasswordKeys = (hash: string | null) => [`confirm:${hash}`]

/**
 * Checks the password of the signed-in admin, typed again for something an open session alone may not do. Null when it
 * is right. Call it before the transaction that acts, and call `administrator` again inside that one. Wrong passwords
 * count against the session, not the account: whoever holds a session cannot lock the owner out, who signs in again.
 */
export async function confirmAdmin(storage: Storage, pepper: string, hash: string | null, password: unknown): Promise<AuthError | null> {
  const keys = ownPasswordKeys(hash)
  const started = storage.transactionSync(() => {
    const user = administrator(storage.sql, hash)
    if ('error' in user) return user
    if (user.password_hash === NO_PASSWORD) return { error: NO_OWN_PASSWORD, status: 403 }
    if (typeof password !== 'string' || !password) return needsConfirm()
    return reserveAttemptKeys(storage.sql, keys) ?? { user }
  })
  if ('error' in started) return started
  if (!plausiblePassword(password) || !(await verifyPassword(password, started.user.password_hash, pepper)).ok) return { error: you('Kata sandi Anda salah.', 'Kata sandimu salah.'), status: 400 }
  clearAttemptKeys(storage.sql, keys)
  return null
}

const needsConfirm = (): AuthError => ({ error: you('Isi kata sandi Anda untuk melanjutkan.', 'Isi kata sandimu untuk melanjutkan.'), status: 400 })

/** Whether changes to admin accounts ask for the acting admin's own password (setting `auth.confirmAdminChanges`). */
const confirmsAdminChanges = (sql: SqlStorage) => getSetting(sql, 'auth.confirmAdminChanges')

function reserveAttempt(sql: SqlStorage, name: string, clientKey: string): AuthError | null {
  return reserveAttemptKeys(sql, [`client:${clientKey}`, [`${NAME}:${name}`, pinOf('member') ? MAX_NAME_ATTEMPTS_PIN : MAX_NAME_ATTEMPTS]])
}

/**
 * Counts one attempt against every key, or answers 429 when any key reached its limit within `ATTEMPT_WINDOW`: a
 * `[key, max]` pair sets its own, a bare key allows `MAX_ATTEMPTS`. Call inside `transactionSync`. Also used by the
 * backup password check (`backup:<id>`).
 */
export function reserveAttemptKeys(sql: SqlStorage, entries: (string | [key: string, max: number])[]): AuthError | null {
  const now = Date.now()
  const keys = entries.map((entry) => (typeof entry === 'string' ? [entry, MAX_ATTEMPTS] as const : entry))
  sql.exec('DELETE FROM auth_attempts WHERE reset_at <= ?', now)
  for (const [key, max] of keys) {
    const attempts = sql.exec<{ attempts: number }>('SELECT attempts FROM auth_attempts WHERE key = ?', key).toArray()[0]?.attempts ?? 0
    if (attempts >= max) return { error: t('Terlalu banyak percobaan. Coba lagi nanti.'), status: 429 }
  }
  for (const [key] of keys) {
    sql.exec(`INSERT INTO auth_attempts (key, attempts, reset_at) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1`, key, now + ATTEMPT_WINDOW)
  }
  return null
}

function clearAttempts(sql: SqlStorage, name: string, clientKey: string) {
  clearAttemptKeys(sql, [`client:${clientKey}`, `${NAME}:${name}`])
}

export function clearAttemptKeys(sql: SqlStorage, keys: string[]) {
  for (const key of keys) sql.exec('DELETE FROM auth_attempts WHERE key = ?', key)
}

/**
 * Signs `userId` in: stores the hash (`sessionHash`) of a new session token, 32 random bytes as 64 hex characters, which
 * the caller sets as the cookie (`sessionCookie`). For
 * plugins that create an account and sign it in, in the same `transactionSync` (a project's own signup).
 */
export function addSession(sql: SqlStorage, userId: number, hash: string) {
  const now = Date.now()
  sql.exec('DELETE FROM auth_sessions WHERE expires_at <= ?', now)
  sql.exec('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hash, userId, now + sessionLifetime())
}

/**
 * Whether a session in use should start its length again: only with ProjectConfig `sessionDays`, and only once a tenth
 * of the length has passed, so a session costs about ten writes per length however often it is used.
 */
function sessionDue(sql: SqlStorage, hash: string): boolean {
  if (PROJECT.sessionDays === undefined) return false
  const row = sql.exec<{ expires_at: number }>('SELECT expires_at FROM auth_sessions WHERE token_hash = ?', hash).toArray()[0]
  return !!row && row.expires_at - Date.now() < sessionLifetime() * 0.9
}

/** Starts the length of a due session again. Checks again whether it is due: requests sent together all ask. */
export async function renewSession(storage: Storage, token: string | null): Promise<void> {
  const hash = await sessionHash(token)
  storage.transactionSync(() => {
    if (hash && sessionUser(storage.sql, hash) && sessionDue(storage.sql, hash)) {
      storage.sql.exec('UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?', Date.now() + sessionLifetime(), hash)
    }
  })
}

/** `setupCode`: the Worker has a `SETUP_CODE` secret, so creating the first admin asks for it (only reported during setup). */
export async function authStatus(storage: Storage, token: string | null, setupCode = false): Promise<SessionStatus> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    const setup = !hasUsers(storage.sql)
    return { setup, user: user ? publicUser(user, passwordAllowed(storage.sql, user.role)) : null, ...(setup && setupCode ? { setupCode: true } : {}), ...(user && sessionDue(storage.sql, hash!) ? { renew: true } : {}) }
  })
}

/**
 * Whether `given` matches the Worker's `SETUP_CODE`. Without one (the default) any value matches. Compares digests, so
 * the time taken does not depend on how much of the code is right.
 */
async function setupCodeMatches(expected: string | undefined, given: unknown): Promise<boolean> {
  if (!expected) return true
  if (typeof given !== 'string' || !given || given.length > 256) return false
  const [a, b] = await Promise.all([digest(expected), digest(given)])
  return a === b
}

/**
 * The first account becomes `admin`. Later accounts are `member` and require public signup and password login mode.
 * When the Worker has a `SETUP_CODE` secret (`setupCode.expected`), the first account also needs that code; a wrong code
 * counts as a failed attempt.
 */
export async function register(storage: Storage, pepper: string, usernameInput: unknown, password: unknown, clientKey: unknown, setupCode: { expected?: string; given?: unknown } = {}): Promise<AuthSessionResult> {
  const username = loginValue(usernameInput)
  const role: AuthRole = hasUsers(storage.sql) ? 'member' : 'admin'
  // An attempt to become the first admin after someone else did: closed, whatever it typed.
  if (username && pinOf(role) && validPassword(password) && !getSetting(storage.sql, 'auth.publicSignup')) return registrationClosed()
  if (!username || !validSecret(password, role) || !validClientKey(clientKey)) {
    return { error: t('Gunakan {login} dan {rule}.', { login: BY_EMAIL ? t('email yang valid') : t('nama pengguna 3–40 karakter'), rule: secretRule(role) }), status: 400 }
  }
  const codeMatches = await setupCodeMatches(setupCode.expected, setupCode.given)
  const attempt = storage.transactionSync(() => {
    if (hasUsers(storage.sql) && !passwordAllowed(storage.sql, 'member')) return passwordDisabled()
    if (hasUsers(storage.sql) && !getSetting(storage.sql, 'auth.publicSignup')) return registrationClosed()
    return reserveAttempt(storage.sql, username, clientKey) ?? (hasUsers(storage.sql) || codeMatches ? null : wrongSetupCode)
  })
  if (attempt) return attempt
  const token = randomHex(32)
  const [hash, tokenHash] = await Promise.all([hashPassword(password, pepper), digest(token)])
  return storage.transactionSync(() => {
    const first = !hasUsers(storage.sql)
    if (!first && !passwordAllowed(storage.sql, 'member')) return passwordDisabled()
    if (!first && !getSetting(storage.sql, 'auth.publicSignup')) return registrationClosed()
    // Another request became the first admin meanwhile: this one's password does not fit a member with a PIN.
    if (!validSecret(password, first ? 'admin' : 'member')) return registrationClosed()
    const created = insertUser(storage.sql, username, hash, first ? 'admin' : 'member', false)
    if ('error' in created) return created
    const user = created
    addSession(storage.sql, user.id, tokenHash)
    clearAttempts(storage.sql, username, clientKey)
    return { user: publicUser(user), token }
  })
}

export async function login(storage: Storage, pepper: string, usernameInput: unknown, password: unknown, clientKey: unknown): Promise<AuthSessionResult> {
  const username = loginValue(usernameInput)
  if (!username || !plausiblePassword(password) || !validClientKey(clientKey)) return { error: invalidCredentials().error, status: 400 }
  const attempt = storage.transactionSync(() => {
    const error = reserveAttempt(storage.sql, username, clientKey)
    if (error) return error
    return { user: storage.sql.exec<Credentials>(`SELECT * FROM users WHERE ${NAME} = ?`, username).toArray()[0] ?? null }
  })
  if ('error' in attempt) return attempt
  const user = attempt.user
  // Unknown and disabled accounts perform the same password derivation as existing accounts.
  const { ok, rehash } = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH, pepper)
  if (!ok || !user || user.active !== 1 || !passwordAllowed(storage.sql, user.role)) return invalidCredentials()
  const token = randomHex(32)
  const [tokenHash, upgraded] = await Promise.all([digest(token), rehash ? hashPassword(password, pepper) : null])
  return storage.transactionSync(() => {
    const current = storage.sql.exec<Credentials>('SELECT * FROM users WHERE id = ?', user.id).toArray()[0]
    if (!current || current.active !== 1 || current.password_hash !== user.password_hash || !passwordAllowed(storage.sql, current.role)) return invalidCredentials()
    if (upgraded) storage.sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', upgraded, current.id)
    addSession(storage.sql, current.id, tokenHash)
    clearAttempts(storage.sql, username, clientKey)
    return { user: publicUser(current), token }
  })
}

/** Server-only credentials; callers may expose availability, never these values. */
export async function googleConfig(storage: Storage, env: object) {
  if (!getSetting(storage.sql, 'auth.googleEnabled')) return null
  const id = getSetting(storage.sql, 'auth.googleClientId')
  if (!id) return null
  const secret = await getSecret(storage, env, 'auth.googleClientSecret')
  return secret ? { id, secret } : null
}

/** Stores a one-use PKCE flow; provider requests stay outside the database write lock. */
export async function googleStart(storage: Storage, browser: string, verifier: string, next: string, clientKey: unknown): Promise<{ state: string } | AuthError> {
  if (typeof browser !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(browser)
    || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
    || typeof next !== 'string' || next.length > 2048 || !next.startsWith('/') || next.startsWith('//') || /[\\\x00-\x20\x7f]/.test(next)
    || !validClientKey(clientKey)) return { error: t('Permintaan login Google tidak valid.'), status: 400 }
  const state = randomHex(32)
  const [stateHash, browserHash] = await Promise.all([digest(state), digest(browser)])
  return storage.transactionSync(() => {
    const now = Date.now()
    storage.sql.exec('DELETE FROM auth_google_flows WHERE expires_at <= ?', now)
    const limited = reserveAttemptKeys(storage.sql, [`google:client:${clientKey}`])
    if (limited) return limited
    storage.sql.exec('INSERT INTO auth_google_flows (state_hash, browser_hash, verifier, next, expires_at) VALUES (?, ?, ?, ?, ?)', stateHash, browserHash, verifier, next, now + GOOGLE_FLOW_LIFETIME)
    return { state }
  })
}

/** Deletes before returning, including mismatched or expired flows, so a state can never be reused. */
export async function googleConsume(storage: Storage, state: string, browser: string): Promise<{ verifier: string; next: string } | AuthError> {
  const invalid: AuthError = { error: t('Sesi login Google tidak valid atau kedaluwarsa. Silakan coba lagi.'), status: 400 }
  if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)
    || typeof browser !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(browser)) return invalid
  const [stateHash, browserHash] = await Promise.all([digest(state), digest(browser)])
  return storage.transactionSync(() => {
    const flow = storage.sql.exec<{ browser_hash: string; verifier: string; next: string; expires_at: number }>(
      'DELETE FROM auth_google_flows WHERE state_hash = ? RETURNING browser_hash, verifier, next, expires_at', stateHash,
    ).toArray()[0]
    if (!flow || flow.expires_at <= Date.now() || flow.browser_hash !== browserHash) return invalid
    return { verifier: flow.verifier, next: flow.next }
  })
}

/**
 * A username made from an email's local part: `Budi.Santoso+kerja@gmail.com` is `budi-santoso`. Null when fewer than
 * three usable characters remain.
 */
export function usernameFromEmail(address: string): string | null {
  const local = address.split('@')[0]!.split('+')[0]!.toLowerCase()
  const name = local.replace(/[^a-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-_]+/, '').slice(0, 40).replace(/[-_]+$/, '')
  return usernameValue(name)
}

/**
 * The username of a new Google account, by username login: from its email, with `-2`, `-3`… when taken. Random when
 * the email gives no username or the project gives usernames its own format (ProjectConfig `username.normalize`).
 * Call inside the transaction that inserts the account.
 */
function googleUsername(sql: SqlStorage, address: string): string {
  const base = NORMALIZE_USERNAME ? null : usernameFromEmail(address)
  if (base) {
    const taken = (name: string) => sql.exec('SELECT 1 FROM users WHERE username = ?', name).toArray().length > 0
    for (let n = 1; n <= 100; n++) {
      const suffix = n === 1 ? '' : `-${n}`
      const name = base.slice(0, 40 - suffix.length).replace(/[-_]+$/, '') + suffix
      if (!taken(name)) return name
    }
  }
  return `google_${randomHex(16)}`
}

/**
 * Whether Google is the authority for an address it reports as verified: its own @gmail.com, or an account of a Google
 * Workspace organization (`hd`). For any other address Google only checked it when the Google account was made; the
 * mailbox may have a new owner since, whom a code by email would then let into the old owner's account, or the other
 * way round. So such an address is neither recorded nor joined: that Google account keeps an account of its own.
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
const googleOwns = (address: string, hd: unknown) => address.endsWith('@gmail.com') || (typeof hd === 'string' && hd !== '')

/** The accounts that proved `address`, those that did it with a code first. */
const verifiedAccounts = (sql: SqlStorage, address: string) => sql.exec<Credentials & { google: number }>(`SELECT users.*, auth_verified_emails.google
  FROM auth_verified_emails JOIN users ON users.id = auth_verified_emails.user_id
  WHERE auth_verified_emails.email = ? ORDER BY auth_verified_emails.google, users.id`, address).toArray()

/** The one member account in `found` somebody may be signed in to by its email, null when there is none, or why not. */
function joinable<T extends Credentials>(found: T[]): T | AuthError | null {
  const [user, other] = found
  if (!user) return null
  if (other) return { error: t('Email ini dipakai lebih dari satu akun. Hubungi {admin}.', { admin: roleLabel('admin') }), status: 409 }
  if (user.active !== 1) return { error: t('Akun dinonaktifkan.'), status: 403 }
  if (user.role === 'admin') return { error: t('Email ini dipakai akun {admin}. Masuk dengan cara yang biasa dipakai akun itu.', { admin: roleLabel('admin') }), status: 403 }
  return user
}

/**
 * The member account that proved `email` is its own, for a plugin that has just proved the same address another way (a
 * code sent to `emailValue(typed)`). Null: no account has it, so create one and `recordVerifiedEmail`. An error: an
 * account has it that may not be opened this way (an admin's, a deactivated one, or more than one); show it, and do
 * not create another account. When a code and Google proved the address for two accounts, the code's is the answer.
 * Google logins take part only with ProjectConfig `accountPerEmail`. Call inside the transaction that signs in.
 */
export function accountByVerifiedEmail(sql: SqlStorage, email: unknown): AuthUserResult | null {
  const address = emailValue(email)
  const found = address ? verifiedAccounts(sql, address) : []
  const byCode = found.filter(account => !account.google)
  const user = joinable(byCode.length ? byCode : found)
  return !user || 'error' in user ? user : { user: publicUser(user, passwordAllowed(sql, user.role)) }
}

/**
 * Records that account `userId` proved `email` is its own: only after its owner entered a code sent there, never for an
 * address that was only typed. Look with `accountByVerifiedEmail` first: an address two accounts proved opens neither.
 * It also becomes the account's contact email when it has none. Call inside the transaction that checked the code.
 */
export function recordVerifiedEmail(sql: SqlStorage, userId: number, email: unknown): void {
  const address = emailValue(email)
  if (!address) throw new Error('recordVerifiedEmail: not an email address.')
  sql.exec(`INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 0)
    ON CONFLICT (email, user_id) DO UPDATE SET google = 0 WHERE google = 1`, address, userId)
  sql.exec("UPDATE users SET profile_email = ? WHERE id = ? AND profile_email = ''", address, userId)
}

/** Keeps what Google proved for an account in step with its last login: an address it no longer reports may be somebody else's. */
function recordGoogleEmail(sql: SqlStorage, userId: number, address: string, owned: boolean) {
  sql.exec('DELETE FROM auth_verified_emails WHERE user_id = ? AND google = 1 AND (email <> ? OR ? = 0)', userId, address, Number(owned))
  if (owned) sql.exec('INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 1) ON CONFLICT DO NOTHING', address, userId)
}

/**
 * The account that waits for the first Google login with `address` (`addGoogleMember`). Only a member account that
 * nobody can open yet: one with a password or a Google identity is somebody's already.
 */
const waitingAccount = (sql: SqlStorage, address: string) => sql.exec<Credentials>(`SELECT users.* FROM auth_google_waiting
  JOIN users ON users.id = auth_google_waiting.user_id
  WHERE auth_google_waiting.email = ? AND users.role = 'member' AND users.password_hash = ?
    AND NOT EXISTS (SELECT 1 FROM auth_google_identities WHERE user_id = users.id)`, address, NO_PASSWORD).toArray()[0]

/**
 * The Worker has already checked Google userinfo and email_verified. The account is the one Google's `sub` belongs to.
 * A new `sub` takes over the account an admin added for its address, if Google is the authority for that address.
 * Otherwise it gets its own account, never one found by email, unless ProjectConfig `accountPerEmail` lets it join.
 * An address that matches no waiting account and one Google is not the authority for get the same answer.
 */
export async function googleLogin(storage: Storage, sub: unknown, email: unknown, name?: unknown, picture?: unknown, hd?: unknown): Promise<AuthSessionResult> {
  const address = emailValue(email)
  const displayName = typeof name === 'string' ? name.trim() : ''
  if (displayName.length > 200 || /[\x00-\x1f\x7f]/.test(displayName)) return { error: t('Nama profil Google tidak valid.'), status: 400 }
  let avatar = ''
  if (picture !== undefined && picture !== null && picture !== '') {
    if (typeof picture !== 'string' || picture.length > 2048) return { error: t('Foto profil Google tidak valid.'), status: 400 }
    try {
      const url = new URL(picture)
      if (url.protocol !== 'https:' || url.username || url.password || url.port || !(url.hostname === 'googleusercontent.com' || url.hostname.endsWith('.googleusercontent.com'))) return { error: t('Foto profil Google tidak valid.'), status: 400 }
      avatar = url.href
    } catch { return { error: t('Foto profil Google tidak valid.'), status: 400 } }
  }
  if (typeof sub !== 'string' || sub.length > 255 || !sub.trim() || /[\x00-\x20\x7f]/.test(sub) || !address) {
    return { error: t('Identitas Google tidak valid.'), status: 400 }
  }
  const token = randomHex(32)
  const tokenHash = await digest(token)
  const owned = googleOwns(address, hd)
  return storage.transactionSync(() => {
    let user = storage.sql.exec<Credentials>(`SELECT users.* FROM auth_google_identities
      JOIN users ON users.id = auth_google_identities.user_id WHERE auth_google_identities.sub = ?`, sub).toArray()[0]
    const joined = !user && PROJECT.accountPerEmail && owned ? joinable(verifiedAccounts(storage.sql, address)) : null
    if (joined && 'error' in joined) return joined
    const waiting = !user && !joined && owned ? waitingAccount(storage.sql, address) : undefined
    if (joined ?? waiting) user = (joined ?? waiting)!
    if (user) {
      if (user.active !== 1) return { error: t('Akun dinonaktifkan.'), status: 403 }
      if (user.must_change_password && passwordAllowed(storage.sql, user.role)) return { error: t('Ganti kata sandi terlebih dahulu.'), status: 403 }
      if (joined || waiting) storage.sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', sub, user.id)
      if (waiting) stopWaiting(storage.sql, user.id)
    } else {
      if (!storage.sql.exec("SELECT id FROM users WHERE role = 'admin' LIMIT 1").toArray().length) {
        return { error: t('Selesaikan setup {admin} terlebih dahulu.', { admin: roleLabel('admin') }), status: 403 }
      }
      if (!getSetting(storage.sql, 'auth.publicSignup')) return registrationClosed()
      const created = insertUser(storage.sql, BY_EMAIL ? address : googleUsername(storage.sql, address), NO_PASSWORD, 'member', false)
      if ('error' in created) return created
      user = created
      storage.sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', sub, user.id)
    }
    if (displayName && !user.display_name_custom && displayName !== user.display_name) {
      storage.sql.exec('UPDATE users SET display_name = ? WHERE id = ?', displayName, user.id)
      user.display_name = displayName
    }
    if (avatar !== (user.avatar_url ?? '')) {
      storage.sql.exec('UPDATE users SET avatar_url = ? WHERE id = ?', avatar, user.id)
      user.avatar_url = avatar
    }
    if (address !== user.profile_email) {
      storage.sql.exec('UPDATE users SET profile_email = ? WHERE id = ?', address, user.id)
      user.profile_email = address
    }
    if (PROJECT.accountPerEmail) recordGoogleEmail(storage.sql, user.id, address, owned)
    addSession(storage.sql, user.id, tokenHash)
    return { user: publicUser(user, passwordAllowed(storage.sql, user.role)), token }
  })
}

export async function updateProfile(storage: Storage, token: string | null, input: unknown): Promise<AuthUserResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return unauthorized
    if (user.must_change_password && passwordAllowed(storage.sql, user.role)) return { error: t('Ganti kata sandi terlebih dahulu.'), status: 403 }
    const value = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>).display_name : undefined
    const name = displayName(value)
    if (!name) return { error: t('Nama harus 1–200 karakter tanpa karakter kontrol.'), status: 400 }
    storage.sql.exec('UPDATE users SET display_name = ?, display_name_custom = 1 WHERE id = ?', name, user.id)
    return { user: publicUser({ ...user, display_name: name }, passwordAllowed(storage.sql, user.role)) }
  })
}

export async function logout(storage: Storage, token: string | null): Promise<AuthMutationResult> {
  const hash = await sessionHash(token)
  if (hash) storage.sql.exec('DELETE FROM auth_sessions WHERE token_hash = ?', hash)
  return { success: true }
}

/** Wrong current passwords count against the session, as in `confirmAdmin`: the person signs in again and goes on. */
export async function changePassword(storage: Storage, pepper: string, token: string | null, currentPassword: unknown, newPassword: unknown): Promise<AuthMutationResult> {
  if (!plausiblePassword(currentPassword)) return { error: t('Kata sandi saat ini salah.'), status: 400 }
  if (!validPassword(newPassword) && !validSecret(newPassword, 'member')) return { error: t('Kata sandi baru harus {passwordRule}.', { passwordRule: PASSWORD_RULE }), status: 400 }
  if (currentPassword === newPassword) return { error: pinOf('member') ? t('PIN atau kata sandi baru harus berbeda dari yang sekarang.') : t('Kata sandi baru harus berbeda dari kata sandi saat ini.'), status: 400 }
  const tokenHash = await sessionHash(token)
  const user = sessionUser(storage.sql, tokenHash)
  if (!user) return unauthorized
  if (!passwordAllowed(storage.sql, user.role)) return passwordDisabled()
  if (!validSecret(newPassword, user.role)) return { error: pinOf(user.role) ? t('PIN baru harus {digits} angka.', { digits: pinOf(user.role)! }) : t('Kata sandi baru harus {passwordRule}.', { passwordRule: PASSWORD_RULE }), status: 400 }
  const keys = ownPasswordKeys(tokenHash)
  const limited = storage.transactionSync(() => reserveAttemptKeys(storage.sql, keys))
  if (limited) return limited
  if (!(await verifyPassword(currentPassword, user.password_hash, pepper)).ok) return { error: t('{label} saat ini salah.', { label: secretLabel(user.role) }), status: 400 }
  clearAttemptKeys(storage.sql, keys)
  const hash = await hashPassword(newPassword, pepper)
  return storage.transactionSync(() => {
    const current = sessionUser(storage.sql, tokenHash)
    if (!current || current.id !== user.id || current.role !== user.role || current.password_hash !== user.password_hash) return unauthorized
    if (!passwordAllowed(storage.sql, current.role)) return passwordDisabled()
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hash, current.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', current.id)
    return { success: true }
  })
}

/** The Google email an account waits for, of the `users` row in an outer query. */
const WAITING_EMAIL = '(SELECT auth_google_waiting.email FROM auth_google_waiting WHERE auth_google_waiting.user_id = users.id)'

/** The accounts table in /admin/users. `search` is the raw query string of the request. */
const USER_LIST: ListSpec = {
  search: `(username || ' ' || display_name || ' ' || profile_email${BY_EMAIL ? " || ' ' || coalesce(email, '')" : ''} || ' ' || coalesce(${WAITING_EMAIL}, ''))`,
  sort: { username: `coalesce(nullif(display_name, ''), ${NAME}) COLLATE NOCASE`, role: 'role', status: 'active', created_at: 'created_at' },
  defaultSort: '-created_at',
  facets: {
    role: { column: 'role', values: { admin: 'admin', member: 'member' } },
    status: { column: 'active', values: { active: 1, inactive: 0 } },
  },
}

export async function listUsers(storage: Storage, token: string | null, search: string): Promise<AuthUsersResult> {
  const hash = await sessionHash(token)
  const query = parseListQuery(new URLSearchParams(search), USER_LIST)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    const columns = `id, username, display_name, profile_email, ${BY_EMAIL ? 'email, ' : ''}role, must_change_password, active, created_at, ${WAITING_EMAIL} AS google_waiting`
    const page = listPage<UserRow>(storage.sql, 'users', columns, USER_LIST, query)
    const passwords = getSetting(storage.sql, 'auth.loginMode') !== 'google-only'
    return { items: page.items.map(user => publicUser(user, passwords || user.role === 'admin')), total: page.total }
  })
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

/** Input as sent: the acting admin's own password is not checked yet. */
type Confirmed<T> = Omit<T, 'current_password'> & { current_password: unknown }

function createInput(value: unknown): Confirmed<CreateUserInput> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  const username = loginValue(input.username)
  if (!username || (input.role !== 'admin' && input.role !== 'member') || !validSecret(input.password, input.role)) return null
  const name = input.display_name === undefined ? '' : displayName(input.display_name)
  if (name === null) return null
  return { username, password: input.password, role: input.role, display_name: name, current_password: input.current_password }
}

function createGoogleInput(value: object): CreateGoogleUserInput | null {
  const { google_email, display_name = '', role = 'member', ...rest } = value as Record<string, unknown>
  const address = emailValue(google_email)
  const name = displayName(display_name)
  return address && name !== null && role === 'member' && !Object.keys(rest).length ? { google_email: address, display_name: name } : null
}

/** Whether an account has `address`: as its login, its contact email, one it proved, or one it waits for. */
function emailTaken(sql: SqlStorage, address: string): boolean {
  return sql.exec(`SELECT 1 FROM users WHERE profile_email = ?1${BY_EMAIL ? ' OR email = ?1' : ''}
    UNION ALL SELECT 1 FROM auth_verified_emails WHERE email = ?1
    UNION ALL SELECT 1 FROM auth_google_waiting WHERE email = ?1 LIMIT 1`, address).toArray().length > 0
}

const stopWaiting = (sql: SqlStorage, userId: number) => { sql.exec('DELETE FROM auth_google_waiting WHERE user_id = ?', userId) }

/**
 * In Google-only mode an admin adds a member by its Google email. The account has no password and waits: the first
 * Google login with that address takes it over (`googleLogin`), in either login mode and while signup is closed.
 */
async function addGoogleMember(storage: Storage, token: string | null, value: object): Promise<AuthUserResult> {
  const input = createGoogleInput(value)
  if (!input) return { error: t('Isi email Google yang valid. Nama boleh kosong, paling banyak 200 karakter.'), status: 400 }
  const tokenHash = await sessionHash(token)
  return storage.transactionSync(() => {
    const { sql } = storage
    const actor = administrator(sql, tokenHash)
    if ('error' in actor) return actor
    if (passwordAllowed(sql, 'member')) return { error: t('Menambah pengguna dengan email Google hanya bisa saat Mode login adalah Google-only.'), status: 403 }
    const { google_email: address, display_name: name } = input
    if (emailTaken(sql, address)) return { error: t('Email ini sudah dipakai akun lain.'), status: 409 }
    const created = insertUser(sql, BY_EMAIL ? address : googleUsername(sql, address), NO_PASSWORD, 'member', false)
    if ('error' in created) return created
    sql.exec('INSERT INTO auth_google_waiting (email, user_id) VALUES (?, ?)', address, created.id)
    if (name) sql.exec('UPDATE users SET display_name = ?, display_name_custom = 1 WHERE id = ?', name, created.id)
    return { user: publicUser({ ...created, display_name: name || created.display_name, google_waiting: address }, false) }
  })
}

/** Adds an account with a temporary password, or a member by its Google email (`CreateGoogleUserInput`). */
export async function createUser(storage: Storage, pepper: string, token: string | null, value: unknown): Promise<AuthUserResult> {
  if (value && typeof value === 'object' && 'google_email' in value) return addGoogleMember(storage, token, value)
  const input = createInput(value)
  if (!input) return { error: pinOf('member') ? t('Isi {nameWord} yang valid, password {passwordRule} ({admin}) atau {memberRule} ({member}), dan peran {admin} atau {member}.', { nameWord: NAME_WORD, passwordRule: PASSWORD_RULE, memberRule: secretRule('member'), admin: roleLabel('admin'), member: roleLabel('member') }) : t('Isi {nameWord} yang valid, password {passwordRule}, dan peran {admin} atau {member}.', { nameWord: NAME_WORD, passwordRule: PASSWORD_RULE, admin: roleLabel('admin'), member: roleLabel('member') }), status: 400 }
  const tokenHash = await sessionHash(token)
  const actor = administrator(storage.sql, tokenHash)
  if ('error' in actor) return actor
  if (!passwordAllowed(storage.sql, input.role)) return passwordDisabled()
  const asks = () => input.role === 'admin' && confirmsAdminChanges(storage.sql)
  const confirmed = asks()
  if (confirmed) {
    const refused = await confirmAdmin(storage, pepper, tokenHash, input.current_password)
    if (refused) return refused
  }
  const hash = await hashPassword(input.password, pepper)
  return storage.transactionSync(() => {
    const currentActor = administrator(storage.sql, tokenHash)
    if ('error' in currentActor) return currentActor
    if (asks() && !confirmed) return needsConfirm()
    const created = insertAccount(storage.sql, input.username, hash, input.role)
    if ('error' in created || !input.display_name) return created
    storage.sql.exec('UPDATE users SET display_name = ?, display_name_custom = 1 WHERE id = ?', input.display_name, created.user.id)
    return { user: { ...created.user, display_name: input.display_name } }
  })
}

/**
 * Inserts an account that must change its password at first login, unless `mustChangePassword` is false (its owner
 * chose the password: a project's own signup). Shared by the admin screen and by plugins that add accounts (a company
 * admin adding staff). `username` is the name it signs in with (`loginValue`): an email
 * when the project signs in by email. Call inside `transactionSync`, after checking who may do this.
 *
 * In Google-only mode a member with a password is refused. One with `NO_PASSWORD` is not: a plugin signs it in another
 * way (a code by email), and that mode only closes passwords.
 */
export function insertAccount(sql: SqlStorage, username: string, passwordHash: string, role: CreateUserInput['role'], mustChangePassword = true): AuthUserResult {
  if (passwordHash !== NO_PASSWORD && !passwordAllowed(sql, role)) return passwordDisabled()
  const user = insertUser(sql, username, passwordHash, role, mustChangePassword)
  return 'error' in user ? user : { user: publicUser(user) }
}

/** Inserts an account by the name it signs in with. By email, its username is random: nobody types it. */
function insertUser(sql: SqlStorage, name: string, passwordHash: string, role: CreateUserInput['role'], mustChange: boolean): Credentials | AuthError {
  if (sql.exec(`SELECT id FROM users WHERE ${NAME} = ?`, name).toArray().length) return usernameTaken
  const [columns, values] = BY_EMAIL ? ['username, email', [crypto.randomUUID(), name]] : ['username', [name]]
  return sql.exec<Credentials>(`INSERT INTO users (${columns}, password_hash, role, must_change_password, active, created_at)
    VALUES (${values.map(() => '?').join(', ')}, ?, ?, ?, 1, ${NOW}) RETURNING *`, ...values, passwordHash, role, mustChange ? 1 : 0).one()
}

function updateInput(value: unknown): Confirmed<UpdateUserInput> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { current_password, ...input } = value as Record<string, unknown>
  const keys = Object.keys(input)
  if (!keys.length || keys.some(key => key !== 'role' && key !== 'active' && key !== 'password' && key !== 'display_name')) return null
  const result: Confirmed<UpdateUserInput> = { current_password }
  if ('display_name' in input) {
    const name = displayName(input.display_name)
    if (name === null) return null
    result.display_name = name
  }
  if ('role' in input) {
    if (input.role !== 'admin' && input.role !== 'member') return null
    result.role = input.role
  }
  if ('active' in input) {
    if (typeof input.active !== 'boolean') return null
    result.active = input.active
  }
  if ('password' in input) {
    // Which of the two fits depends on the account's role: updateUser checks that.
    if (!validPassword(input.password) && !validSecret(input.password, 'member')) return null
    result.password = input.password
  }
  return result
}

function isLastAdmin(sql: SqlStorage, user: UserRow): boolean {
  return user.role === 'admin' && user.active === 1
    && sql.exec<{ count: number }>("SELECT count(*) AS count FROM users WHERE role = 'admin' AND active = 1").one().count <= 1
}

export async function updateUser(storage: Storage, pepper: string, token: string | null, id: unknown, value: unknown): Promise<AuthMutationResult> {
  const input = updateInput(value)
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !input) return { error: t('ID pengguna atau perubahan tidak valid.'), status: 400 }
  const tokenHash = await sessionHash(token)
  const actor = administrator(storage.sql, tokenHash)
  if ('error' in actor) return actor
  const find = () => storage.sql.exec<Credentials>('SELECT * FROM users WHERE id = ?', id).toArray()[0]
  // A new password for an admin account (one's own too), or the admin role for a member: each opens an admin account to whoever sent it.
  const asks = (user: Credentials) => (user.role === 'admin' ? input.password !== undefined : input.role === 'admin') && confirmsAdminChanges(storage.sql)
  const target = find()
  const confirmed = !!target && asks(target)
  if (confirmed) {
    const refused = await confirmAdmin(storage, pepper, tokenHash, input.current_password)
    if (refused) return refused
  }
  const hash = input.password !== undefined ? await hashPassword(input.password, pepper) : null
  return storage.transactionSync(() => {
    const currentActor = administrator(storage.sql, tokenHash)
    if ('error' in currentActor) return currentActor
    const user = find()
    if (!user) return { error: t('Pengguna tidak ditemukan.'), status: 404 }
    if (asks(user) && !confirmed) return needsConfirm()
    const role = input.role ?? user.role
    if (hash && !passwordAllowed(storage.sql, role)) return passwordDisabled()
    // With member PINs, a role change needs the other kind: a PIN must not open an admin account. An account without a password (Google) has nothing to replace.
    const replaces = role !== user.role && !!pinOf('member') && user.password_hash !== NO_PASSWORD
    if (input.password !== undefined ? !validSecret(input.password, role) : replaces) return { error: replaces ? t('Isi {rule} baru untuk peran ini.', { rule: secretRule(role) }) : t('Isi {rule}.', { rule: secretRule(role) }), status: 400 }
    // Whoever takes over a waiting account is known only by an address an admin typed: never an admin account.
    const waits = storage.sql.exec('SELECT 1 FROM auth_google_waiting WHERE user_id = ?', id).toArray().length > 0
    if (waits && !hash && role === 'admin') return { error: t('Akun ini masih menunggu login Google pertama. Ubah perannya setelah orangnya masuk.'), status: 409 }
    const active = input.active === undefined ? user.active : Number(input.active)
    if ((role !== 'admin' || active !== 1) && isLastAdmin(storage.sql, user)) return { error: t('{Admin} aktif terakhir tidak dapat dinonaktifkan atau diturunkan.', { Admin: roleTitle('admin') }), status: 409 }
    storage.sql.exec(`UPDATE users SET role = ?, active = ?, password_hash = ?, must_change_password = ? WHERE id = ?`,
      role, active, hash ?? user.password_hash, hash ? 1 : user.must_change_password, id)
    // With a password it is a normal account: a Google login no longer takes it over.
    if (waits && hash) stopWaiting(storage.sql, id)
    // An empty name clears it: the username shows again, and a later Google login may set one.
    if (input.display_name !== undefined) storage.sql.exec('UPDATE users SET display_name = ?, display_name_custom = ? WHERE id = ?', input.display_name, input.display_name ? 1 : 0, id)
    if (role !== user.role || active !== 1 || hash) storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', id)
    return { success: true }
  })
}

/**
 * Deletes an account and what features tie to it with ON DELETE CASCADE (sessions, notes). `in_use`: a row points at
 * the account without it (history a feature must keep), and nothing was deleted.
 */
function removeAccount(sql: SqlStorage, id: number): 'removed' | 'missing' | 'in_use' {
  try {
    return sql.exec('DELETE FROM users WHERE id = ? RETURNING id', id).toArray().length ? 'removed' : 'missing'
  } catch (error) {
    if (error instanceof Error && /FOREIGN KEY constraint/i.test(error.message)) return 'in_use'
    throw error
  }
}

/** An admin deletes another account. Never their own: that is `deleteOwnAccount`. */
export async function deleteUser(storage: Storage, token: string | null, id: unknown): Promise<AuthMutationResult> {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return { error: t('ID pengguna tidak valid.'), status: 400 }
  const tokenHash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, tokenHash)
    if ('error' in actor) return actor
    if (actor.id === id) return { error: t('Akun sendiri tidak dapat dihapus.'), status: 409 }
    const outcome = removeAccount(storage.sql, id)
    if (outcome === 'missing') return { error: t('Pengguna tidak ditemukan.'), status: 404 }
    if (outcome === 'in_use') return { error: t('Akun masih dipakai data lain dan tidak dapat dihapus. Nonaktifkan saja.'), status: 409 }
    return { success: true }
  })
}

/**
 * Somebody deletes the account they are signed in to (ProjectConfig `deleteOwnAccount`): `input` is a
 * `DeleteAccountInput`. An account with a password it can sign in with also gives that; the others (Google, a code)
 * confirm with the word alone. Everything is checked again in the transaction that deletes.
 */
export async function deleteOwnAccount(storage: Storage, pepper: string, token: string | null, input: unknown): Promise<DeleteAccountResult> {
  if (!PROJECT.deleteOwnAccount) return { error: t('Tidak ditemukan.'), status: 404 }
  const { sql } = storage
  const fields = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
  const hash = await sessionHash(token)
  const check = (): { user: Credentials; asksPassword: boolean } | AuthError => {
    const user = sessionUser(sql, hash)
    if (!user) return unauthorized
    const passwords = passwordAllowed(sql, user.role)
    if (user.must_change_password && passwords) return { error: t('Ganti kata sandi terlebih dahulu.'), status: 403 }
    if (fields.id !== user.id) return { error: t('Sesi ini sudah memakai akun lain. Muat ulang halaman ini.'), status: 409 }
    if (fields.confirm !== DELETE_WORD) return { error: t('Ketik {word} untuk menghapus akun.', { word: DELETE_WORD }), status: 400 }
    if (isLastAdmin(sql, user)) return { error: t('{Admin} aktif terakhir tidak dapat menghapus akunnya. Jadikan akun lain {admin} dulu.', { Admin: roleTitle('admin'), admin: roleLabel('admin') }), status: 409 }
    return { user, asksPassword: passwords && user.password_hash !== NO_PASSWORD }
  }
  const started = storage.transactionSync(() => {
    const checked = check()
    if ('error' in checked || !checked.asksPassword) return checked
    return reserveAttemptKeys(sql, [`delete:${checked.user.id}`]) ?? checked
  })
  if ('error' in started) return started
  const { user, asksPassword } = started
  if (asksPassword && !(plausiblePassword(fields.password) && (await verifyPassword(fields.password, user.password_hash, pepper)).ok)) {
    return { error: t('{label} salah.', { label: secretLabel(user.role) }), status: 400 }
  }
  return storage.transactionSync(() => {
    const current = check()
    if ('error' in current) return current
    if (current.asksPassword !== asksPassword || current.user.password_hash !== user.password_hash) return unauthorized
    if (removeAccount(sql, user.id) === 'in_use') return { error: t('Akun masih dipakai data lain dan tidak dapat dihapus. Hubungi {admin}.', { admin: roleLabel('admin') }), status: 409 }
    return { success: true, id: user.id }
  })
}

export async function recoverAdmin(storage: Storage, pepper: string, usernameInput: unknown, password: unknown): Promise<AuthMutationResult> {
  const username = loginValue(usernameInput)
  if (!username || !validPassword(password)) return { error: t('Isi {nameWord} {admin} yang sudah ada dan password {passwordRule}.', { nameWord: NAME_WORD, admin: roleLabel('admin'), passwordRule: PASSWORD_RULE }), status: 400 }
  const existing = storage.sql.exec<Credentials>(`SELECT * FROM users WHERE ${NAME} = ? AND role = 'admin'`, username).toArray()[0]
  if (!existing) return { error: t('{Admin} tidak ditemukan.', { Admin: roleTitle('admin') }), status: 404 }
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const user = storage.sql.exec<Credentials>(`SELECT * FROM users WHERE ${NAME} = ? AND role = 'admin'`, username).toArray()[0]
    if (!user) return { error: t('{Admin} tidak ditemukan.', { Admin: roleTitle('admin') }), status: 404 }
    storage.sql.exec('UPDATE users SET password_hash = ?, active = 1, must_change_password = 1 WHERE id = ?', hash, user.id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', user.id)
    clearAttempts(storage.sql, username, '')
    return { success: true }
  })
}

// Admin recovery (ADMIN_RECOVERY_CODE). The Cloudflare account owner sets the secret to `<expiry, Unix seconds>.<random>`
// (`bun run recovery-code`, or the web installer); its holder may set any active admin's name and password once.
const RECOVERY_CODE = /^(\d{10})\.([A-Za-z0-9_-]{32,128})$/
/** A code may expire at most this far ahead, so a forgotten secret stops working by itself. */
export const RECOVERY_MAX_LIFETIME = 24 * 60 * 60 * 1000
const invalidRecovery: AuthError = { error: t('Kode pemulihan salah, sudah dipakai, atau kedaluwarsa.'), status: 403 }
const recoveryKeys = (clientKey: string) => [`recovery:client:${clientKey}`]
export type RecoveryAdmin = { id: number; name: string }

/** The given code when it is the Worker's code: its digest (the only form ever stored) and expiry. Compares digests. */
async function recoveryMatch(expected: string | undefined, given: unknown): Promise<{ hash: string; expiresAt: number } | null> {
  if (!expected || typeof given !== 'string' || !given || given.length > 256) return null
  const [a, b] = await Promise.all([digest(expected), digest(given.trim())])
  const parsed = RECOVERY_CODE.exec(expected)
  return a === b && parsed ? { hash: a, expiresAt: Number(parsed[1]) * 1000 } : null
}

/** Whether a matching code is within its lifetime and not used yet. Call inside `transactionSync`. */
function recoveryUsable(sql: SqlStorage, match: { hash: string; expiresAt: number } | null): boolean {
  const now = Date.now()
  if (!match || match.expiresAt <= now || match.expiresAt - now > RECOVERY_MAX_LIFETIME) return false
  return sql.exec('SELECT 1 FROM auth_recovery_codes WHERE code_hash = ?', match.hash).toArray().length === 0
}

function activeAdmin(sql: SqlStorage, id: number): Credentials | null {
  return sql.exec<Credentials>("SELECT * FROM users WHERE id = ? AND role = 'admin' AND active = 1", id).toArray()[0] ?? null
}

/**
 * Step 1: the active admins a valid code may recover (the holder may have forgotten the name too). Every call counts
 * as an attempt; a valid code clears them. Without a valid code the answer is the same whether or not admins exist.
 */
export async function recoveryAdmins(storage: Storage, expected: string | undefined, code: unknown, clientKey: unknown): Promise<{ admins: RecoveryAdmin[] } | AuthError> {
  if (!validClientKey(clientKey)) return { error: t('Permintaan tidak valid.'), status: 400 }
  const match = await recoveryMatch(expected, code)
  return storage.transactionSync(() => {
    const limited = reserveAttemptKeys(storage.sql, recoveryKeys(clientKey))
    if (limited) return limited
    if (!recoveryUsable(storage.sql, match)) return invalidRecovery
    clearAttemptKeys(storage.sql, recoveryKeys(clientKey))
    const admins = storage.sql.exec<Credentials>("SELECT * FROM users WHERE role = 'admin' AND active = 1 ORDER BY id").toArray()
    return { admins: admins.map(user => ({ id: user.id, name: accountName(user) })) }
  })
}

/**
 * Step 2: sets an active admin's password and, when `name` is given, the name it signs in with. Using the code, the
 * change, and ending that admin's sessions happen in one transaction; only the code's digest is stored.
 */
export async function recoverWithCode(storage: Storage, pepper: string, expected: string | undefined, code: unknown, clientKey: unknown, input: unknown): Promise<AuthMutationResult> {
  const fields = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
  const { id, password } = fields
  const name = fields.name === undefined || fields.name === '' ? null : loginValue(fields.name)
  if (!validClientKey(clientKey) || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !validPassword(password) || (fields.name !== undefined && fields.name !== '' && !name)) {
    return { error: t('Pilih {admin}, isi {nameWord} yang valid, dan kata sandi {passwordRule}.', { admin: roleLabel('admin'), nameWord: NAME_WORD, passwordRule: PASSWORD_RULE }), status: 400 }
  }
  const match = await recoveryMatch(expected, code)
  const checked = storage.transactionSync(() => {
    const limited = reserveAttemptKeys(storage.sql, recoveryKeys(clientKey))
    if (limited) return limited
    return recoveryUsable(storage.sql, match) && activeAdmin(storage.sql, id) ? null : invalidRecovery
  })
  if (checked) return checked
  const hash = await hashPassword(password, pepper)
  return storage.transactionSync(() => {
    const user = activeAdmin(storage.sql, id)
    if (!recoveryUsable(storage.sql, match) || !user) return invalidRecovery
    if (name && storage.sql.exec(`SELECT id FROM users WHERE ${NAME} = ? AND id != ?`, name, id).toArray().length) return usernameTaken
    storage.sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', match!.hash, Date.now())
    storage.sql.exec(`UPDATE users SET ${NAME} = ?, password_hash = ?, must_change_password = 0 WHERE id = ?`, name ?? accountName(user), hash, id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', id)
    clearAttemptKeys(storage.sql, recoveryKeys(clientKey))
    return { success: true }
  })
}
