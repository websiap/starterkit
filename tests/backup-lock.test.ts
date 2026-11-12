import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { BUSY_MESSAGE, DbBusy, WriteLock, isBusy } from '@/server/lock'
import { Db, database } from '@/server/db'
import { bootstrapAdmin, call } from './helpers'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
/** 'pending' if the promise has not settled after `ms`. */
const stateAfter = (promise: Promise<unknown>, ms = 60) =>
  Promise.race([promise.then(() => 'settled', () => 'settled'), sleep(ms).then(() => 'pending')])

const limits = { writeWaitMs: 200, startWaitMs: 200, backupMs: 60_000, bufferBytes: 1 }

describe('WriteLock', () => {
  it('runs writes at once while no backup holds the lock', async () => {
    const lock = new WriteLock(limits)
    expect(await lock.write(() => 42)).toBe(42)
    expect(await lock.write(async () => 'async')).toBe('async')
    expect(lock.writers).toBe(0)
  })

  it('makes a write wait for the backup, then runs it', async () => {
    const lock = new WriteLock(limits)
    const held = await lock.acquire()
    if ('error' in held) throw new Error(held.error)
    let ran = false
    const write = lock.write(() => { ran = true; return 'done' })
    expect(await stateAfter(write)).toBe('pending')
    expect(ran).toBe(false)
    held.release()
    expect(await write).toBe('done')
  })

  it('gives up on a write after writeWaitMs with DbBusy', async () => {
    const lock = new WriteLock({ ...limits, writeWaitMs: 30 })
    const held = await lock.acquire()
    if ('error' in held) throw new Error(held.error)
    let ran = false
    const error = await lock.write(() => { ran = true }).catch(e => e)
    expect(error).toBeInstanceOf(DbBusy)
    expect(error.message).toBe(BUSY_MESSAGE)
    expect(isBusy(error)).toBe(true)
    expect(ran).toBe(false)
    held.release()
  })

  it('makes a backup wait for writes already running (awaiting before their transaction)', async () => {
    const lock = new WriteLock(limits)
    const gate = deferred()
    const write = lock.write(async () => { await gate.promise; return 'written' })
    expect(lock.writers).toBe(1)
    const acquire = lock.acquire()
    expect(await stateAfter(acquire)).toBe('pending')
    // While the backup waits for the running write, new writes already wait for the backup.
    const later = lock.write(() => 'later')
    expect(await stateAfter(later, 20)).toBe('pending')
    gate.resolve()
    expect(await write).toBe('written')
    const held = await acquire
    if ('error' in held) throw new Error(held.error)
    expect(await stateAfter(later, 20)).toBe('pending')
    held.release()
    expect(await later).toBe('later')
  })

  it('answers 503 when running writes do not finish within startWaitMs, and lets waiting writes go', async () => {
    const lock = new WriteLock({ ...limits, startWaitMs: 30 })
    const gate = deferred()
    const write = lock.write(() => gate.promise)
    const result = await lock.acquire()
    expect(result).toEqual({ error: BUSY_MESSAGE, status: 503 })
    expect(await lock.write(() => 'free')).toBe('free')
    gate.resolve()
    await write
  })

  it('allows one backup at a time (409)', async () => {
    const lock = new WriteLock(limits)
    const first = await lock.acquire()
    if ('error' in first) throw new Error(first.error)
    expect(await lock.acquire()).toEqual({ error: 'Backup lain sedang berjalan.', status: 409 })
    first.release()
    const second = await lock.acquire()
    expect('release' in second).toBe(true)
  })

  it('release is idempotent and a failing write still frees its slot', async () => {
    const lock = new WriteLock(limits)
    await expect(lock.write(() => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(lock.writers).toBe(0)
    const held = await lock.acquire()
    if ('error' in held) throw new Error(held.error)
    held.release()
    held.release()
    const again = await lock.acquire()
    expect('release' in again).toBe(true)
  })

  it('never lets a write start while a backup holds the lock, even right after a release', async () => {
    const lock = new WriteLock(limits)
    const first = await lock.acquire()
    if ('error' in first) throw new Error(first.error)
    const write = lock.write(() => lock.held)
    first.release()
    const second = lock.acquire() // in the same turn as the release: takes the lock before the write continues
    const held = await second
    if ('error' in held) throw new Error(held.error)
    expect(await stateAfter(write, 20)).toBe('pending')
    held.release()
    expect(await write).toBe(false)
  })
})

// Every RPC method on Db, by kind. A method missing here fails the test: decide whether it writes,
// and wrap it in the write lock if it does (see the comment in src/server/db.ts).
// startBackup is a read: it takes the lock itself (as the backup), it does not wait for it as a write.
const READ = ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'listNotes', 'getNote', 'findPublishedNote', 'backupInfo', 'startBackup'] as const
const WRITE = ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings', 'saveNote', 'deleteNote', 'createBackupTicket'] as const

// Harmless arguments; only whether the call waits matters.
const ARGS: Record<string, unknown[]> = {
  authStatus: [null], listUsers: [null, ''], userStats: [null], adminSettings: [null], publicSettings: [],
  listNotes: [1, ''], getNote: [1, 1], findPublishedNote: [1],
  register: ['x', 'y', 'k'], login: ['x', 'y', 'k'], logout: [null], changePassword: [null, 'a', 'b'],
  createUser: [null, {}], updateUser: [null, 1, {}], deleteUser: [null, 1], recoverAdmin: ['nobody', 'Some-password-123!'],
  saveSettings: [null, 'site', {}], saveNote: [1, { title: 'x', content: 'y', status: 'draft' }, 999], deleteNote: [1, 999],
  backupInfo: [null], startBackup: [null, 'x'], createBackupTicket: [null, 'x'],
}

const main = () => env.DB.get(env.DB.idFromName('main'))
const lockOfMain = () => runInDurableObject(main(), instance => Db.lockOf(instance as Db))
/**
 * Takes the backup lock inside the Durable Object (its promises and timers must belong to the object,
 * not to the test) and returns a release that also runs inside it.
 */
async function holdLock() {
  const held = await runInDurableObject(main(), instance => Db.lockOf(instance as Db).acquire())
  if ('error' in held) throw new Error(held.error)
  return { release: () => runInDurableObject(main(), () => held.release()) }
}

describe('Db method classification', () => {
  it('lists every RPC method on Db as read or write', () => {
    const methods = Object.getOwnPropertyNames(Db.prototype).filter(name => name !== 'constructor').sort()
    expect(methods).toEqual([...READ, ...WRITE].sort())
    expect(READ.filter(name => (WRITE as readonly string[]).includes(name))).toEqual([])
  })

  it('makes every write method wait while a backup holds the lock, and no read method', async () => {
    const lock = await lockOfMain()
    lock.limits.writeWaitMs = 5_000
    const held = await holdLock()
    const db = database(env) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const writes = Object.fromEntries(WRITE.map(name => [name, db[name]!(...ARGS[name]!)]))
    const reads = Object.fromEntries(READ.map(name => [name, db[name]!(...ARGS[name]!)]))
    const readStates = Object.fromEntries(await Promise.all(READ.map(async name => [name, await stateAfter(reads[name]!, 500)])))
    const writeStates = Object.fromEntries(await Promise.all(WRITE.map(async name => [name, await stateAfter(writes[name]!, 100)])))
    expect(readStates).toEqual(Object.fromEntries(READ.map(name => [name, 'settled'])))
    expect(writeStates).toEqual(Object.fromEntries(WRITE.map(name => [name, 'pending'])))
    await held.release()
    await Promise.allSettled(Object.values(writes))
  })
})

describe('write lock through HTTP', () => {
  it('answers 503 with a readable message when a write waits too long', async () => {
    const { cookie } = await bootstrapAdmin()
    const lock = await lockOfMain()
    lock.limits.writeWaitMs = 30
    const held = await holdLock()
    const response = await call('/api/notes', { method: 'POST', cookie, body: { title: 'x', content: 'y', status: 'draft' } })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: BUSY_MESSAGE })
    await held.release()
  })

  it('lets a write that waited complete once the backup ends', async () => {
    const { cookie } = await bootstrapAdmin()
    const held = await holdLock()
    const pending = call('/api/notes', { method: 'POST', cookie, body: { title: 'tunggu', content: 'y', status: 'draft' } })
    expect(await stateAfter(pending, 100)).toBe('pending')
    await held.release()
    expect((await pending).status).toBe(201)
  })
})
