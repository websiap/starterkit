import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_NAME, LOGIN } from '@/app.config'
import { ROWLESS_TABLES, backupFileName } from '@/features/backup/dump'
import { migrations } from '@/server/migrations'
import { BackupTickets } from '@/features/backup/tickets'
import { database, lockOf } from '@/server/db'
import { MULTIPLE_ADMINS, PASSWORD, accountSession, addAccount, bootstrapAdmin } from './helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const tokenOf = (cookie: string) => cookie.split('=')[1]!
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const stateAfter = (promise: Promise<unknown>, ms = 60) =>
  Promise.race([promise.then(() => 'settled', () => 'settled'), sleep(ms).then(() => 'pending')])
const decoder = new TextDecoder()

// Uses APP_NAME so the tests pass unchanged in a project with its own name.
const fileNamePattern = new RegExp(`^${backupFileName(APP_NAME, new Date(0)).replace(/\d{8}-\d{6}\.sql$/, '')}\\d{8}-\\d{6}\\.sql$`)

async function admin() {
  const { cookie, user } = await bootstrapAdmin()
  return { token: tokenOf(cookie), cookie, user }
}

async function member(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const cookie = await accountSession(adminCookie, name, role)
  return { token: tokenOf(cookie), cookie }
}

/** The name the backup header and log show for an account (a project may not let you choose it, e.g. sign-up by email). */
const usernameOf = (id: number) =>
  runInDurableObject(main(), (_instance, state) => state.storage.sql.exec<{ name: string }>(`SELECT ${LOGIN === 'email' ? 'email' : 'username'} AS name FROM users WHERE id = ?`, id).one().name)

/** Lowers the backup limits of the `main` object (inside it, so its timers belong to it). */
const setLimits = (limits: { backupMs?: number; bufferBytes?: number }) =>
  runInDurableObject(main(), instance => { Object.assign(lockOf(instance).limits, limits) })

async function ticketFor(token: string, password = PASSWORD) {
  const result = await database(env).createBackupTicket(token, password)
  if ('error' in result) throw new Error(`ticket: ${result.status} ${result.error}`)
  return result.ticket
}

async function start(token: string) {
  const result = await database(env).startBackup(token, await ticketFor(token))
  if ('error' in result) throw new Error(`start: ${result.status} ${result.error}`)
  return result
}

const backupLogs = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(args => String(args[0])).filter(line => line.includes('"db.backup"')).map(line => JSON.parse(line))

afterEach(() => { vi.restoreAllMocks() })

describe('BackupTickets', () => {
  it('redeems a ticket once, for its own user, before it expires', async () => {
    const tickets = new BackupTickets(30_000)
    const a = await tickets.issue(1, 1_000)
    expect(a).toMatch(/^[a-f0-9]{64}$/)
    expect(await tickets.redeem(a, 1, 2_000)).toBe(true)
    expect(await tickets.redeem(a, 1, 2_000)).toBe(false)

    const b = await tickets.issue(1, 1_000)
    expect(await tickets.redeem(b, 1, 31_001)).toBe(false)

    const c = await tickets.issue(1, 1_000)
    expect(await tickets.redeem(c, 2, 2_000)).toBe(false)
    expect(await tickets.redeem(c, 1, 2_000)).toBe(false) // a wrong-user attempt used it up

    expect(await tickets.redeem('not-a-ticket', 1, 2_000)).toBe(false)
    expect(await tickets.redeem(null, 1, 2_000)).toBe(false)
  })

  it('drops expired tickets when a new one is issued', async () => {
    const tickets = new BackupTickets(30_000)
    await tickets.issue(1, 0)
    await tickets.issue(1, 0)
    expect(tickets.size).toBe(2)
    await tickets.issue(1, 40_000)
    expect(tickets.size).toBe(1)
  })
})

describe('backupInfo', () => {
  it('reports the database size and row counts, marking short-lived tables', async () => {
    const { token, cookie } = await admin()
    expect((await addAccount(cookie, 'alice')).ok).toBe(true)
    const info = await database(env).backupInfo(token)
    if ('error' in info) throw new Error(info.error)
    expect(info.sizeBytes).toBeGreaterThan(0)
    // The starter's two, plus any short-lived tables a project adds to ROWLESS_TABLES.
    expect(info.excludedRows).toEqual(ROWLESS_TABLES.filter(name => info.tables.some(table => table.name === name)))
    expect(info.excludedRows).toEqual(expect.arrayContaining(['auth_sessions', 'auth_attempts']))
    expect(info.tables).toEqual(expect.arrayContaining([
      { name: 'users', rows: 2 },
      { name: 'auth_sessions', rows: 1 },
      { name: '_migrations', rows: migrations.length },
    ]))
    expect(info.tables.map(table => table.name)).not.toContain('sqlite_sequence')
  })

  it('is for admins only', async () => {
    const { cookie } = await admin()
    const { token } = await member(cookie)
    expect(await database(env).backupInfo(token)).toMatchObject({ status: 403 })
    expect(await database(env).backupInfo(null)).toMatchObject({ status: 401 })
  })
})

describe('createBackupTicket', () => {
  it('needs the admin’s current password', async () => {
    const { token } = await admin()
    expect(await database(env).createBackupTicket(token, 'Wrong-password-123!')).toEqual({ error: 'Kata sandi salah.', status: 400 })
    expect(await database(env).createBackupTicket(token, 42)).toEqual({ error: 'Kata sandi salah.', status: 400 })
    expect(await database(env).createBackupTicket(token, PASSWORD)).toEqual({ ticket: expect.stringMatching(/^[a-f0-9]{64}$/) })
  })

  it('limits wrong passwords per admin, and a correct one resets the count', async () => {
    const { token } = await admin()
    for (let i = 0; i < 4; i++) expect(await database(env).createBackupTicket(token, 'Wrong-password-123!')).toMatchObject({ status: 400 })
    expect(await database(env).createBackupTicket(token, PASSWORD)).toHaveProperty('ticket')
    for (let i = 0; i < 5; i++) expect(await database(env).createBackupTicket(token, 'Wrong-password-123!')).toMatchObject({ status: 400 })
    expect(await database(env).createBackupTicket(token, PASSWORD)).toEqual({ error: 'Terlalu banyak percobaan. Coba lagi nanti.', status: 429 })
  })

  it('is for admins only', async () => {
    const { cookie } = await admin()
    const { token } = await member(cookie)
    expect(await database(env).createBackupTicket(token, 'Changed-password-123!')).toMatchObject({ status: 403 })
    expect(await database(env).createBackupTicket(null, PASSWORD)).toMatchObject({ status: 401 })
  })
})

describe('startBackup', () => {
  it('streams the whole dump and names the file', async () => {
    const { token, user } = await admin()
    const { stream, fileName } = await start(token)
    expect(fileName).toMatch(fileNamePattern)
    const text = await new Response(stream).text()
    expect(text.startsWith(`-- ${APP_NAME} database backup\n-- Created: `)).toBe(true)
    expect(text).toContain(` by ${await usernameOf(user.id)}\n`)
    expect(text).toContain('INSERT INTO "users"')
    expect(text.endsWith('COMMIT;\n')).toBe(true)
  })

  it.skipIf(!MULTIPLE_ADMINS)('refuses a ticket issued to another admin, and the ticket is then spent', async () => {
    const { token, cookie } = await admin()
    const other = await member(cookie, 'second', 'admin')
    const ticket = await ticketFor(token)
    expect(await database(env).startBackup(other.token, ticket)).toEqual({ error: 'Tiket tidak valid atau kedaluwarsa. Ulangi.', status: 403 })
    expect(await database(env).startBackup(token, ticket)).toMatchObject({ status: 403 })
  })

  it('accepts a ticket once', async () => {
    const { token } = await admin()
    const ticket = await ticketFor(token)
    const first = await database(env).startBackup(token, ticket)
    if ('error' in first) throw new Error(first.error)
    await first.stream.cancel()
    expect(await database(env).startBackup(token, ticket)).toEqual({ error: 'Tiket tidak valid atau kedaluwarsa. Ulangi.', status: 403 })
    expect(await database(env).startBackup(token, 'f'.repeat(64))).toMatchObject({ status: 403 })
    const fresh = await database(env).startBackup(token, await ticketFor(token))
    if ('error' in fresh) throw new Error(fresh.error)
    await fresh.stream.cancel()
  })

  it('refuses members and anonymous callers', async () => {
    const { cookie } = await admin()
    const { token } = await member(cookie)
    expect(await database(env).startBackup(token, 'f'.repeat(64))).toMatchObject({ status: 403 })
    expect(await database(env).startBackup(null, 'f'.repeat(64))).toMatchObject({ status: 401 })
  })

  it('is a snapshot: with no buffer, a write sent mid-stream waits and is not in the dump', async () => {
    const { token, cookie } = await admin()
    await setLimits({ bufferBytes: 1 })
    const { stream } = await start(token)
    const reader = stream.getReader()
    const first = await reader.read()
    expect(decoder.decode(first.value)).toContain('BEGIN TRANSACTION;')

    const write = addAccount(cookie, 'saat-backup')
    expect(await stateAfter(write, 100)).toBe('pending')

    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += decoder.decode(value)
    }
    expect(rest.endsWith('COMMIT;\n')).toBe(true)
    expect(rest).not.toContain('saat-backup')
    expect((await write).ok).toBe(true)
  })

  it('releases the lock once the dump is generated, while a slow reader is still downloading the buffer', async () => {
    const log = vi.spyOn(console, 'log')
    const { token, cookie } = await admin()
    const { stream } = await start(token)
    const reader = stream.getReader()
    // Read only the first piece; the rest waits in the buffer. (RPC may already deliver several chunks in it.)
    let text = decoder.decode((await reader.read()).value)
    await sleep(50)
    expect(backupLogs(log)).toEqual([expect.objectContaining({ outcome: 'done' })])
    const write = addAccount(cookie, 'saat-unduh')
    expect(await stateAfter(write, 500)).toBe('settled')
    expect((await write).ok).toBe(true)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      text += decoder.decode(value)
    }
    expect(text.endsWith('COMMIT;\n')).toBe(true)
    expect(text).not.toContain('saat-unduh')
  })

  it('a time limit does not cut a download whose dump was already generated', async () => {
    const { token } = await admin()
    await setLimits({ backupMs: 50 })
    const { stream } = await start(token)
    const reader = stream.getReader()
    let text = decoder.decode((await reader.read()).value)
    await sleep(120)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      text += decoder.decode(value)
    }
    expect(text.endsWith('COMMIT;\n')).toBe(true)
  })

  it('allows one backup at a time', async () => {
    const { token } = await admin()
    // Asking for a ticket writes (auth_attempts), so it would wait for the running backup: get it first.
    const second = await ticketFor(token)
    await setLimits({ bufferBytes: 1 }) // otherwise the first backup is generated and done at once
    const { stream } = await start(token)
    expect(await database(env).startBackup(token, second)).toEqual({ error: 'Backup lain sedang berjalan.', status: 409 })
    await stream.cancel()
  })

  it('releases the lock when the download is cancelled, and logs it', async () => {
    const log = vi.spyOn(console, 'log')
    const { token, cookie, user } = await admin()
    await setLimits({ bufferBytes: 1 })
    const { stream } = await start(token)
    const reader = stream.getReader()
    await reader.read()
    await reader.cancel()
    await sleep(100)
    const response = await addAccount(cookie, 'sesudah')
    expect(response.ok).toBe(true)
    expect(backupLogs(log)).toEqual([expect.objectContaining({ event: 'db.backup', username: await usernameOf(user.id), outcome: 'cancelled' })])
  })

  it('stops after the time limit: the stream errors without COMMIT and the lock is released', async () => {
    const log = vi.spyOn(console, 'log')
    const { token, cookie } = await admin()
    await setLimits({ backupMs: 50, bufferBytes: 1 })
    const { stream } = await start(token)
    const reader = stream.getReader()
    let text = decoder.decode((await reader.read()).value)
    await sleep(120)
    const error = await (async () => {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return null
        text += decoder.decode(value)
      }
    })().catch(e => e)
    expect(error).toBeInstanceOf(Error)
    expect(text).not.toContain('COMMIT;')
    const response = await addAccount(cookie, 'sesudah')
    expect(response.ok).toBe(true)
    expect(backupLogs(log)).toEqual([expect.objectContaining({ outcome: 'timeout' })])
  })

  it('logs a finished backup with its size and row count', async () => {
    const log = vi.spyOn(console, 'log')
    const { token, user } = await admin()
    const { stream } = await start(token)
    const text = await new Response(stream).text()
    const [entry] = backupLogs(log)
    expect(entry).toEqual({
      event: 'db.backup', userId: user.id, username: await usernameOf(user.id), mode: 'full', outcome: 'done',
      bytes: new TextEncoder().encode(text).length, rows: text.match(/^INSERT INTO "/gm)!.length, ms: expect.any(Number),
    })
  })
})
