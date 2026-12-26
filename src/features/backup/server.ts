import { APP_NAME } from '@/app.config'
import type { AuthError } from '@/features/auth/contract'
import type { BackupMode, DatabaseInfo } from './contract'
import { accountName, administrator, clearAttemptKeys, reserveAttemptKeys, sessionHash, verifyPassword } from '@/features/auth/server'
import type { Held, WriteLock } from '@/server/lock'
import { ROWLESS_TABLES, backupFileName, dumpChunks, tableSizes } from './dump'
import type { BackupTickets } from './tickets'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const wrongPassword: AuthError = { error: t('Kata sandi salah.'), status: 400 }
const invalidTicket: AuthError = { error: t('Tiket tidak valid atau kedaluwarsa. Ulangi.'), status: 403 }

/** Size and row counts for the backup page. Admins only. */
export async function backupInfo(storage: Storage, token: string | null): Promise<DatabaseInfo | AuthError> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const user = administrator(storage.sql, hash)
    if ('error' in user) return user
    const tables = tableSizes(storage.sql)
    const names = tables.map(table => table.name)
    return { sizeBytes: storage.sql.databaseSize, tables, excludedRows: ROWLESS_TABLES.filter(name => names.includes(name)) }
  })
}

/**
 * Checks the admin's current password and issues a single-use download ticket. Wrong passwords count
 * against `backup:<userId>` with the login limits; a correct one clears the count. No password rehash
 * is written here.
 */
export async function createBackupTicket(storage: Storage, pepper: string, tickets: BackupTickets, token: string | null, password: unknown): Promise<{ ticket: string } | AuthError> {
  const hash = await sessionHash(token)
  const reserved = storage.transactionSync(() => {
    const user = administrator(storage.sql, hash)
    if ('error' in user) return user
    return reserveAttemptKeys(storage.sql, [`backup:${user.id}`]) ?? { user }
  })
  if ('error' in reserved) return reserved
  const { user } = reserved
  if (typeof password !== 'string' || password.length > 128 || !(await verifyPassword(password, user.password_hash, pepper)).ok) return wrongPassword
  const changed = storage.transactionSync(() => {
    const current = administrator(storage.sql, hash)
    if ('error' in current) return current
    if (current.id !== user.id || current.password_hash !== user.password_hash) return wrongPassword
    clearAttemptKeys(storage.sql, [`backup:${user.id}`])
    return null
  })
  if (changed) return changed
  return { ticket: await tickets.issue(user.id) }
}

/**
 * Redeems the ticket, takes the write lock as the backup, and returns the dump as a stream. The lock is
 * released when the dump is fully generated (up to `bufferBytes` ahead of the reader), when the stream
 * is cancelled or fails, or when generation reaches `lock.limits.backupMs`.
 */
export async function startBackup(storage: Storage, lock: WriteLock, tickets: BackupTickets, token: string | null, ticket: unknown, mode: BackupMode = 'full', now = new Date()): Promise<{ stream: ReadableStream<Uint8Array>; fileName: string } | AuthError> {
  const hash = await sessionHash(token)
  const user = storage.transactionSync(() => administrator(storage.sql, hash))
  if ('error' in user) return user
  if (!(await tickets.redeem(ticket, user.id))) return invalidTicket
  const held = await lock.acquire()
  if ('error' in held) return held
  return {
    stream: backupStream(storage.sql, held, { userId: user.id, username: accountName(user), now, mode, limitMs: lock.limits.backupMs, bufferBytes: lock.limits.bufferBytes }),
    fileName: backupFileName(APP_NAME, now, mode),
  }
}

// Backup export (BACKUP_EXPORT_CODE). The Cloudflare account owner sets the secret to `<expiry, Unix seconds>.<64 hex>`
// (the web installer does, for its "Backup sekarang"); its holder downloads one full backup without signing in to the
// app. The code works once and for at most an hour, so a forgotten secret stops working by itself.
const EXPORT_CODE = /^(\d{10})\.([a-f0-9]{64})$/
export const EXPORT_MAX_LIFETIME = 60 * 60 * 1000
const invalidExportCode: AuthError = { error: t('Kode backup salah, sudah dipakai, atau kedaluwarsa.'), status: 403 }

const sha256 = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('')

/**
 * Checks `code` against the Worker's `expected` code, takes the write lock as the backup, records the code as used
 * while holding it (so two downloads with one code cannot both start), and returns the dump as a stream.
 */
export async function startBackupExport(storage: Storage, lock: WriteLock, expected: string | undefined, code: unknown, mode: BackupMode = 'full', now = new Date()): Promise<{ stream: ReadableStream<Uint8Array>; fileName: string } | AuthError> {
  const parsed = expected ? EXPORT_CODE.exec(expected) : null
  if (!parsed || typeof code !== 'string' || code.length > 256) return invalidExportCode
  const [hash, given] = await Promise.all([sha256(expected!), sha256(code.trim())])
  const expiresAt = Number(parsed[1]) * 1000
  if (hash !== given || expiresAt <= now.getTime() || expiresAt - now.getTime() > EXPORT_MAX_LIFETIME) return invalidExportCode
  const used = () => storage.sql.exec('SELECT 1 FROM backup_export_codes WHERE code_hash = ?', hash).toArray().length > 0
  if (used()) return invalidExportCode
  const held = await lock.acquire()
  if ('error' in held) return held
  const fresh = storage.transactionSync(() => {
    if (used()) return false
    storage.sql.exec('INSERT INTO backup_export_codes (code_hash, used_at) VALUES (?, ?)', hash, now.getTime())
    return true
  })
  if (!fresh) { held.release(); return invalidExportCode }
  return {
    stream: backupStream(storage.sql, held, { userId: 0, username: t('kode backup (Cloudflare)'), now, mode, limitMs: lock.limits.backupMs, bufferBytes: lock.limits.bufferBytes }),
    fileName: backupFileName(APP_NAME, now, mode),
  }
}

type StreamMeta = { userId: number; username: string; now: Date; mode: BackupMode; limitMs: number; bufferBytes: number }
type Outcome = 'done' | 'cancelled' | 'timeout' | 'error'

function backupStream(sql: SqlStorage, held: Held, meta: StreamMeta): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const chunks = dumpChunks(sql, { appName: APP_NAME, username: meta.username, now: meta.now, mode: meta.mode })
  const started = Date.now()
  let bytes = 0
  let rows = 0
  let finished = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const finish = (outcome: Outcome) => {
    if (finished) return false
    finished = true
    clearTimeout(timer)
    chunks.return(undefined)
    held.release()
    console.log(JSON.stringify({ event: 'db.backup', userId: meta.userId, username: meta.username, mode: meta.mode, outcome, bytes, rows, ms: Date.now() - started }))
    return true
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      // Erroring the stream leaves the file without COMMIT, so a cut-off dump never loads half.
      timer = setTimeout(() => { if (finish('timeout')) controller.error(new Error(t('Backup melewati batas waktu.'))) }, meta.limitMs)
    },
    pull(controller) {
      if (finished) return
      try {
        const next = chunks.next()
        if (next.done) {
          finish('done')
          controller.close()
          return
        }
        const data = encoder.encode(next.value)
        bytes += data.byteLength
        rows += next.value.match(/^INSERT INTO "/gm)?.length ?? 0
        controller.enqueue(data)
      } catch (error) {
        console.error(error)
        finish('error')
        controller.error(error)
      }
    },
    cancel() {
      finish('cancelled')
    },
  // The stream keeps calling pull() until `bufferBytes` are queued, so the dump is generated ahead of a
  // slow reader and the lock is released as soon as generation ends. Once it ended, the time limit no
  // longer applies: the rest is only the buffer draining to the browser.
  }, new ByteLengthQueuingStrategy({ highWaterMark: meta.bufferBytes }))
}
