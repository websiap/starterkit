import { clearAttemptKeys, reserveAttemptKeys, sessionHash, sessionUser, verifyPassword } from '@/features/auth/server'
import type { AuthError } from '@/features/auth/contract'
import { DELETE_WORD, type OwnAccount } from './contract'
import { siteInfo } from './server'

// "Hapus akun saya" (docs/installer/website/SPEC.md §3.7). Runs inside the Db Durable Object. The account is always the
// one the session belongs to.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Member = NonNullable<ReturnType<typeof sessionUser>>

/** How long after signing in a Google account needs no second sign-in to be deleted. */
export const FRESH_MS = 10 * 60_000
/** What a new session gets (SESSION_LIFETIME in features/auth/server.ts, not exported): its age is read from its end. */
const SESSION_MS = 7 * 86400_000

const unauthorized: AuthError = { error: 'Silakan login.', status: 401 }
const wrongPassword: AuthError = { error: 'Kata sandi salah.', status: 400 }
const lastAdmin: AuthError = { error: 'Anda satu-satunya admin yang aktif. Jadikan orang lain admin dulu, baru hapus akun ini.', status: 409 }

const usesGoogle = (sql: SqlStorage, id: number) => sql.exec('SELECT 1 FROM auth_google_identities WHERE user_id = ? LIMIT 1', id).toArray().length > 0
const isLastAdmin = (sql: SqlStorage, user: Member) => user.role === 'admin'
  && !sql.exec("SELECT 1 FROM users WHERE role = 'admin' AND active = 1 AND id <> ? LIMIT 1", user.id).toArray().length
const justSignedIn = (sql: SqlStorage, hash: string) =>
  sql.exec('SELECT 1 FROM auth_sessions WHERE token_hash = ? AND expires_at > ?', hash, Date.now() + SESSION_MS - FRESH_MS).toArray().length > 0

/** What the page says will be deleted and what stays, and how this account confirms it. */
export async function ownAccount(sql: SqlStorage, token: string | null): Promise<OwnAccount | null> {
  const hash = await sessionHash(token)
  const user = sessionUser(sql, hash)
  if (!hash || !user) return null
  return {
    id: user.id, name: user.display_name || user.username, login: user.profile_email || user.username,
    confirm: !usesGoogle(sql, user.id) ? 'password' : justSignedIn(sql, hash) ? 'none' : 'google',
    lastAdmin: isLastAdmin(sql, user),
    vault: sql.exec('SELECT 1 FROM installer_vaults WHERE user_id = ?', user.id).toArray().length > 0,
    apps: sql.exec<{ usecase: string; host: string }>('SELECT usecase, coalesce(custom_domain, host) AS host FROM installer_installations WHERE user_id = ? ORDER BY id', user.id).toArray(),
    backupDays: siteInfo(sql).backupDays,
  }
}

/**
 * Deletes the account of this session. `id` is the account the page showed: another sign-in in the meantime must not
 * change whose account goes. Everything is checked again in the transaction that deletes.
 */
export async function deleteOwnAccount(storage: Storage, pepper: string, token: string | null, input: { id: unknown; word: unknown; password: unknown }): Promise<{ success: true; id: number } | AuthError> {
  const { sql } = storage
  const hash = await sessionHash(token)
  if (!hash) return unauthorized
  const check = (): Member | AuthError => {
    const user = sessionUser(sql, hash)
    if (!user) return unauthorized
    if (user.id !== input.id) return { error: 'Anda sudah masuk dengan akun lain. Muat ulang halaman ini.', status: 409 }
    if (input.word !== DELETE_WORD) return { error: `Ketik ${DELETE_WORD} untuk melanjutkan.`, status: 400 }
    return isLastAdmin(sql, user) ? lastAdmin : user
  }
  const started = storage.transactionSync(() => {
    const user = check()
    if ('error' in user) return user
    if (usesGoogle(sql, user.id)) return justSignedIn(sql, hash) ? { user, google: true } : { error: 'Masuk lagi dengan Google dulu, lalu hapus akunnya dalam 10 menit.', status: 403 }
    return reserveAttemptKeys(sql, [`delete:${user.id}`]) ?? { user, google: false }
  })
  if ('error' in started) return started
  const { user, google } = started
  if (!google && (typeof input.password !== 'string' || input.password.length > 128 || !(await verifyPassword(input.password, user.password_hash, pepper)).ok)) return wrongPassword
  return storage.transactionSync(() => {
    const current = check()
    if ('error' in current) return current
    if (current.password_hash !== user.password_hash) return wrongPassword
    // Sessions, the Google link, installations, the vault, and MCP grants go with the row (ON DELETE CASCADE).
    try {
      sql.exec('DELETE FROM users WHERE id = ?', user.id)
    } catch (error) {
      if (error instanceof Error && /FOREIGN KEY constraint/i.test(error.message)) return { error: 'Akun masih dipakai data lain. Minta admin WebSIAP menghapusnya.', status: 409 }
      throw error
    }
    clearAttemptKeys(sql, [`delete:${user.id}`, `backup:${user.id}`, `username:${user.username}`])
    return { success: true, id: user.id }
  })
}
