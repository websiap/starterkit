import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

// Phase 0 runtime proof (docs/donations/DESIGN.md §5): can the job core change SQL and the alarm in one atomic step
// on the pinned workerd? Each test runs in its own object so the alarms do not meet.
let next = 0
const inObject = <R>(callback: (state: DurableObjectState) => Promise<R> | R) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(`alarm-proof-${next++}`)), (_, state) => callback(state))

const setup = (sql: SqlStorage) => sql.exec('CREATE TABLE IF NOT EXISTS proof_jobs (id INTEGER PRIMARY KEY, due INTEGER NOT NULL)')
const jobs = (sql: SqlStorage) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM proof_jobs').one().n
const earliest = (sql: SqlStorage) => sql.exec<{ due: number | null }>('SELECT min(due) AS due FROM proof_jobs').one().due
const soon = (minutes: number) => Date.now() + minutes * 60_000

describe('alarm and SQL in one transaction', () => {
  it('transactionSync: an unawaited setAlarm commits with the rows', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const at = soon(10)
    storage.transactionSync(() => {
      storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', at)
      void storage.setAlarm(at)
    })
    expect(jobs(storage.sql)).toBe(1)
    expect(await storage.getAlarm()).toBe(at)
  }))

  it('transactionSync: a throw rolls back the rows and the alarm', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const before = soon(30)
    await storage.setAlarm(before)
    expect(() => storage.transactionSync(() => {
      storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', soon(5))
      void storage.setAlarm(soon(5))
      throw new Error('stop')
    })).toThrow('stop')
    expect(jobs(storage.sql)).toBe(0)
    expect(await storage.getAlarm()).toBe(before)
  }))

  it('transactionSync: a throw also undoes deleteAlarm', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const before = soon(30)
    await storage.setAlarm(before)
    expect(() => storage.transactionSync(() => {
      void storage.deleteAlarm()
      throw new Error('stop')
    })).toThrow('stop')
    expect(await storage.getAlarm()).toBe(before)
  }))

  it('transaction(async): a throw rolls back the rows and the alarm', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const before = soon(30)
    await storage.setAlarm(before)
    await expect(storage.transaction(async (txn) => {
      storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', soon(5))
      await txn.setAlarm(soon(5))
      throw new Error('stop')
    })).rejects.toThrow('stop')
    expect(jobs(storage.sql)).toBe(0)
    expect(await storage.getAlarm()).toBe(before)
  }))
})

describe('the earliest deadline under concurrent writers', () => {
  it('an awaited getAlarm/setAlarm pair loses an earlier deadline set in between', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const late = soon(60)
    const early = soon(1)
    // Writer A reads the alarm, then awaits; writer B adds earlier work meanwhile; A then sets its later time.
    const current = await storage.getAlarm()
    storage.transactionSync(() => { storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', early); void storage.setAlarm(early) })
    storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', late)
    if (current === null || late < current) await storage.setAlarm(late)
    expect(await storage.getAlarm()).toBe(late) // the 1-minute job now waits an hour
    expect(earliest(storage.sql)).toBe(early)
  }))

  it('recomputing from SQL inside each synchronous transaction keeps the earliest, in any order', () => inObject(async ({ storage }) => {
    setup(storage.sql)
    const enqueue = (due: number) => storage.transactionSync(() => {
      storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', due)
      void storage.setAlarm(earliest(storage.sql)!)
    })
    const times = [soon(60), soon(1), soon(30)]
    await Promise.all(times.map(async (due, i) => { await new Promise(resolve => setTimeout(resolve, (3 - i) * 5)); enqueue(due) }))
    expect(await storage.getAlarm()).toBe(Math.min(...times))
    // Finishing the earliest job moves the alarm to the next one, in the same transaction.
    storage.transactionSync(() => {
      storage.sql.exec('DELETE FROM proof_jobs WHERE due = ?', Math.min(...times))
      void storage.setAlarm(earliest(storage.sql)!)
    })
    expect(await storage.getAlarm()).toBe(times[2])
  }))
})

describe('after a restart', () => {
  it('keeps the committed rows and alarm', async () => {
    const stub = env.DB.get(env.DB.idFromName('alarm-proof-restart'))
    const at = soon(10)
    await runInDurableObject(stub, (instance, { storage }) => {
      Object.assign(instance, { proofMarker: true })
      setup(storage.sql)
      storage.transactionSync(() => { storage.sql.exec('INSERT INTO proof_jobs (due) VALUES (?)', at); void storage.setAlarm(at) })
    })
    await runInDurableObject(stub, (_, state) => { try { state.abort('restart') } catch { /* the abort ends this call */ } }).catch(() => {})
    const fresh = env.DB.get(env.DB.idFromName('alarm-proof-restart'))
    // The marker on the old instance is gone: this is a new instance reading what storage kept.
    expect(await runInDurableObject(fresh, async (instance, { storage }) => ['proofMarker' in instance, jobs(storage.sql), await storage.getAlarm()])).toEqual([false, 1, at])
  })
})
