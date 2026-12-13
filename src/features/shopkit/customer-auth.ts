// Customer accounts on the storefront (Durable Object only): signup, login, logout, the account page, password change,
// and Lupa Password by email. Passwords, attempt limits, and session hashing reuse the starter's helpers; sessions and
// reset links live in Shopkit's own short-lived tables, apart from staff sessions.
import { clearAttemptKeys, hashPassword, reserveAttemptKeys, sessionHash, verifyPassword } from '@/features/auth/server'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import type { FieldErrors } from './contract'
import { validEmail, validNewPassword, type Account, type AccountInput, type CustomerAddress, type SignupInput } from './customer'
import { newCustomerCode, saveAddresses, unknownDistrict } from './customers'
import { general } from './general'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Failure = { error: string; status: 400 | 401 | 422 | 429 | 503 }
export type Signed = { token: string }

const DAY = 86_400_000
export const SESSION_DAYS = 30
const RESET_MINUTES = 60
const LOGIN_PER_CLIENT = 20
const wrong: Failure = { error: 'Email atau password salah.', status: 401 }

const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')

function addSession(sql: SqlStorage, customerId: number, hash: string, now = Date.now(), staffId: number | null = null) {
  sql.exec('DELETE FROM shopkit_customer_sessions WHERE expires_at <= ?', now)
  sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)', hash, customerId, now,
    now + (staffId === null ? SESSION_DAYS * DAY : STAFF_SESSION_HOURS * 3_600_000), staffId)
}
export const STAFF_SESSION_HOURS = 2

/** The signed-in customer's id for a session hash, or null. */
export function customerIdOf(sql: SqlStorage, hash: string | null): number | null {
  if (!hash) return null
  return sql.exec<{ customer_id: number }>('SELECT customer_id FROM shopkit_customer_sessions WHERE hash = ? AND expires_at > ?', hash, Date.now()).toArray()[0]?.customer_id ?? null
}

/** The reseller group of the signed-in customer, or null (no session, or not a reseller). */
export function resellerGroupOf(sql: SqlStorage, hash: string | null): number | null {
  const id = customerIdOf(sql, hash)
  return id === null ? null : sql.exec<{ g: number | null }>('SELECT reseller_group_id AS g FROM shopkit_customers WHERE id = ?', id).toArray()[0]?.g ?? null
}

export async function signup(storage: Storage, pepper: string, input: SignupInput, clientKey: string): Promise<Signed | FieldErrors | Failure> {
  const { sql } = storage
  const taken = (): FieldErrors | Failure | null => {
    const limited = reserveAttemptKeys(sql, [[`shopkit-signup:${clientKey}`, 10]])
    if (limited) return limited as Failure
    const row = sql.exec<{ type: string }>('SELECT type FROM shopkit_customers WHERE email = ?', input.email).toArray()[0]
    if (!row) return null
    // A Tamu or Manual email proves itself through Lupa Password, so nobody claims another buyer's orders by signing up.
    return { errors: { email: row.type === 'login' ? 'Email ini sudah terdaftar. Silakan masuk.' : 'Email ini pernah dipakai berbelanja. Buat password lewat Lupa Password.' } }
  }
  const early = storage.transactionSync(taken)
  if (early) return early
  const [hash, token] = [await hashPassword(input.password, pepper), randomToken()]
  const tokenHash = (await sessionHash(token))!
  return storage.transactionSync((): Signed | FieldErrors => {
    if (sql.exec('SELECT 1 FROM shopkit_customers WHERE email = ?', input.email).toArray().length) return { errors: { email: 'Email ini sudah terdaftar. Silakan masuk.' } }
    const now = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO shopkit_customers (code, first_name, last_name, email, newsletter, type, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'login', ?, ?, ?) RETURNING id`, newCustomerCode(sql), input.firstName, input.lastName, input.email, input.newsletter ? 1 : 0, hash, now, now).one().id
    addSession(sql, id, tokenHash, now)
    return { token }
  })
}

export async function login(storage: Storage, pepper: string, emailInput: unknown, password: unknown, clientKey: string): Promise<Signed | Failure> {
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : ''
  if (!validEmail(email) || typeof password !== 'string' || !password || password.length > 128) return { ...wrong, status: 400 }
  const { sql } = storage
  const keys = [`shopkit-login:${email}`, `shopkit-login-client:${clientKey}`]
  const found = storage.transactionSync(() => {
    const limited = reserveAttemptKeys(sql, [keys[0]!, [keys[1]!, LOGIN_PER_CLIENT]])
    if (limited) return limited as Failure
    return { row: sql.exec<{ id: number; password_hash: string | null }>("SELECT id, password_hash FROM shopkit_customers WHERE email = ? AND type = 'login'", email).toArray()[0] ?? null }
  })
  if ('error' in found) return found
  // Unknown emails derive against an invalid hash too, so both answers take the same time.
  const { ok, rehash } = await verifyPassword(password, found.row?.password_hash ?? '', pepper)
  if (!ok || !found.row) return wrong
  const token = randomToken()
  const [tokenHash, upgraded] = await Promise.all([sessionHash(token), rehash ? hashPassword(password, pepper) : null])
  return storage.transactionSync((): Signed | Failure => {
    const current = sql.exec<{ password_hash: string | null }>("SELECT password_hash FROM shopkit_customers WHERE id = ? AND type = 'login'", found.row!.id).toArray()[0]
    if (!current || current.password_hash !== found.row!.password_hash) return wrong
    if (upgraded) sql.exec('UPDATE shopkit_customers SET password_hash = ? WHERE id = ?', upgraded, found.row!.id)
    addSession(sql, found.row!.id, tokenHash!)
    clearAttemptKeys(sql, keys)
    return { token }
  })
}

export function logout(sql: SqlStorage, hash: string | null): { ok: true } {
  if (hash) sql.exec('DELETE FROM shopkit_customer_sessions WHERE hash = ?', hash)
  return { ok: true }
}

export function getAccount(sql: SqlStorage, hash: string | null): Account | null {
  const id = customerIdOf(sql, hash)
  if (id === null) return null
  const row = sql.exec<{ code: string; first_name: string; last_name: string; email: string; phone: string; newsletter: number; type: Account['type'] }>(
    'SELECT code, first_name, last_name, email, phone, newsletter, type FROM shopkit_customers WHERE id = ?', id).toArray()[0]
  const asStaff = sql.exec<{ staff_id: number | null }>('SELECT staff_id FROM shopkit_customer_sessions WHERE hash = ?', hash).one().staff_id !== null
  if (!row) return null
  const addresses = sql.exec<CustomerAddress>(`SELECT a.id, a.name, a.phone, a.district, coalesce(r.label, '') AS region, a.address, a.postal_code AS postalCode
    FROM shopkit_customer_addresses a LEFT JOIN shopkit_regions r ON r.code = a.district WHERE a.customer_id = ? ORDER BY a.position, a.id`, id).toArray()
  const orders = sql.exec<Account['orders'][number] & { secret: string }>(`SELECT number, secret, total, payment_status, shipping_status, created_at FROM shopkit_orders
    WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`, id).toArray().map(({ secret, ...o }) => ({ ...o, url: `/invoice/${o.number}?s=${secret}` }))
  return { code: row.code, firstName: row.first_name, lastName: row.last_name, email: row.email, phone: row.phone, newsletter: !!row.newsletter, type: row.type, asStaff, addresses, orders }
}

export function saveAccount(storage: Storage, hash: string | null, input: AccountInput): { ok: true } | FieldErrors | Failure {
  const { sql } = storage
  return storage.transactionSync(() => {
    const id = customerIdOf(sql, hash)
    if (id === null) return { error: 'Silakan masuk lagi.', status: 401 } as Failure
    if (unknownDistrict(sql, input.addresses)) return { errors: { addresses: 'Pilih kecamatan setiap alamat.' } }
    sql.exec('UPDATE shopkit_customers SET first_name = ?, last_name = ?, phone = ?, newsletter = ?, updated_at = ? WHERE id = ?',
      input.firstName, input.lastName, input.phone, input.newsletter ? 1 : 0, Date.now(), id)
    saveAddresses(sql, id, input.addresses)
    return { ok: true as const }
  })
}

/** Ubah Password: needs the current one; other sessions end, this one stays. */
export async function changePassword(storage: Storage, pepper: string, hash: string | null, current: unknown, next: unknown): Promise<{ ok: true } | FieldErrors | Failure> {
  const { sql } = storage
  const id = customerIdOf(sql, hash)
  if (id === null) return { error: 'Silakan masuk lagi.', status: 401 }
  if (!validNewPassword(next)) return { errors: { password: 'Password baru minimal 8 karakter.' } }
  const limited = storage.transactionSync(() => reserveAttemptKeys(sql, [[`shopkit-password:${id}`, 5]]))
  if (limited) return limited as Failure
  const stored = sql.exec<{ password_hash: string | null }>('SELECT password_hash FROM shopkit_customers WHERE id = ?', id).one().password_hash
  if (typeof current !== 'string' || !(await verifyPassword(current, stored ?? '', pepper)).ok) return { errors: { current: 'Password sekarang salah.' } }
  const fresh = await hashPassword(next, pepper)
  return storage.transactionSync(() => {
    if (sql.exec<{ password_hash: string | null }>('SELECT password_hash FROM shopkit_customers WHERE id = ?', id).one().password_hash !== stored) return { error: 'Password baru saja berubah. Muat ulang halaman.', status: 422 } as Failure
    sql.exec('UPDATE shopkit_customers SET password_hash = ?, updated_at = ? WHERE id = ?', fresh, Date.now(), id)
    sql.exec('DELETE FROM shopkit_customer_sessions WHERE customer_id = ? AND hash <> ?', id, hash)
    clearAttemptKeys(sql, [`shopkit-password:${id}`])
    return { ok: true as const }
  })
}

/**
 * Lupa Password: mails a one-hour link to a customer with this email (any type: a Tamu becomes Bisa Login by setting
 * a password). The answer is the same whether or not the email is known. 503 while the store cannot send mail.
 */
export async function requestReset(storage: Storage, emailInput: unknown, clientKey: string, origin: string): Promise<{ ok: true } | Failure> {
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : ''
  if (!validEmail(email)) return { error: 'Isi email yang benar.', status: 400 }
  const { sql } = storage
  if (!mailEnabled(sql)) return { error: 'Toko belum bisa mengirim email. Hubungi toko untuk mengatur ulang password.', status: 503 }
  const token = randomToken()
  const hash = (await sessionHash(token))!
  return storage.transactionSync(() => {
    const limited = reserveAttemptKeys(sql, [[`shopkit-reset:${clientKey}`, 5], [`shopkit-reset:${email}`, 3]])
    if (limited) return limited as Failure
    const row = sql.exec<{ id: number; first_name: string }>('SELECT id, first_name FROM shopkit_customers WHERE email = ?', email).toArray()[0]
    if (!row) return { ok: true as const }
    const now = Date.now()
    sql.exec('DELETE FROM shopkit_customer_resets WHERE expires_at <= ? OR customer_id = ?', now, row.id)
    sql.exec('INSERT INTO shopkit_customer_resets (hash, customer_id, expires_at) VALUES (?, ?, ?)', hash, row.id, now + RESET_MINUTES * 60_000)
    const store = general(sql).storeName || 'Toko'
    const link = `${origin}/akun/reset?token=${token}`
    enqueueMail(sql, { to: email, subject: `Atur password akun ${store}`, ref: `shopkit:reset:${row.id}`,
      text: `Halo ${row.first_name},\n\nBuka tautan ini untuk membuat password baru (berlaku ${RESET_MINUTES} menit):\n${link}\n\nAbaikan email ini bila kamu tidak memintanya.\n\n${store}` })
    return { ok: true as const }
  })
}

/** Sets a new password from a reset link and signs the customer in; every other session ends. */
export async function resetPassword(storage: Storage, pepper: string, token: unknown, password: unknown): Promise<Signed | FieldErrors | Failure> {
  const hash = await sessionHash(typeof token === 'string' ? token : null)
  if (!validNewPassword(password)) return { errors: { password: 'Password minimal 8 karakter.' } }
  const invalid: Failure = { error: 'Tautan ini tidak berlaku lagi. Minta tautan baru.', status: 400 }
  if (!hash) return invalid
  const fresh = await hashPassword(password, pepper)
  const session = randomToken()
  const sessionKey = (await sessionHash(session))!
  const { sql } = storage
  return storage.transactionSync((): Signed | Failure => {
    const row = sql.exec<{ customer_id: number }>('SELECT customer_id FROM shopkit_customer_resets WHERE hash = ? AND expires_at > ?', hash, Date.now()).toArray()[0]
    if (!row) return invalid
    sql.exec('DELETE FROM shopkit_customer_resets WHERE customer_id = ?', row.customer_id)
    sql.exec('DELETE FROM shopkit_customer_sessions WHERE customer_id = ?', row.customer_id)
    sql.exec("UPDATE shopkit_customers SET password_hash = ?, type = 'login', updated_at = ? WHERE id = ?", fresh, Date.now(), row.customer_id)
    addSession(sql, row.customer_id, sessionKey)
    return { token: session }
  })
}

/** Login Sebagai Pelanggan: a two-hour storefront session for staff, recorded in the customer's Riwayat. Null for an unknown code. */
export async function loginAs(storage: Storage, staffId: number, code: string): Promise<Signed | null> {
  const token = randomToken()
  const hash = (await sessionHash(token))!
  const { sql } = storage
  return storage.transactionSync(() => {
    const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', code).toArray()[0]
    if (!row) return null
    const now = Date.now()
    addSession(sql, row.id, hash, now, staffId)
    sql.exec("INSERT INTO shopkit_customer_events (customer_id, type, actor_id, at) VALUES (?, 'login_as', ?, ?)", row.id, staffId, now)
    return { token }
  })
}

/** Ubah Password by staff: the customer becomes Bisa Login (it needs an email) and every session of it ends. */
export async function setPassword(storage: Storage, pepper: string, staffId: number, code: string, password: unknown): Promise<{ ok: true } | FieldErrors | null> {
  if (!validNewPassword(password)) return { errors: { password: 'Password minimal 8 karakter.' } }
  const hash = await hashPassword(password, pepper)
  const { sql } = storage
  return storage.transactionSync(() => {
    const row = sql.exec<{ id: number; email: string }>('SELECT id, email FROM shopkit_customers WHERE code = ?', code).toArray()[0]
    if (!row) return null
    if (!row.email) return { errors: { password: 'Isi email pelanggan dulu: email dipakai untuk masuk.' } }
    const now = Date.now()
    sql.exec("UPDATE shopkit_customers SET password_hash = ?, type = 'login', updated_at = ? WHERE id = ?", hash, now, row.id)
    sql.exec('DELETE FROM shopkit_customer_sessions WHERE customer_id = ?', row.id)
    sql.exec('DELETE FROM shopkit_customer_resets WHERE customer_id = ?', row.id)
    sql.exec("INSERT INTO shopkit_customer_events (customer_id, type, actor_id, at) VALUES (?, 'password_set', ?, ?)", row.id, staffId, now)
    return { ok: true as const }
  })
}
