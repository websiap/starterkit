// TC-24: one day of monitoring for 50 sites stays within the Free plan budget (SPEC section 13). The test connects 50
// fake sites, moves the clock one day ahead (every site then has its daily sync and its vulnerability lookups due
// during the day), and runs each alarm at the time the Db set it, counting alarms, outbound requests, and SQLite rows.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin } from '../../../tests/helpers'
import { addSite, connect, fakeSite, main, raw } from '@/features/sites/test-helpers'
import { MONITOR_LIMITS } from './server'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const SITES = 50

/** Counts the rows every `sql.exec` cursor read and wrote, in the Durable Object's isolate. */
async function countRows() {
  const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
  await runInDurableObject(main(), (_, state) => {
    const proto = Object.getPrototypeOf(state.storage.sql) as SqlStorage
    const exec = proto.exec
    vi.spyOn(proto, 'exec').mockImplementation(function (this: SqlStorage, ...args: Parameters<SqlStorage['exec']>) {
      const cursor = exec.apply(this, args)
      cursors.push(cursor)
      return cursor
    })
  })
  return () => cursors.reduce((sum, c) => ({ read: sum.read + c.rowsRead, written: sum.written + c.rowsWritten }), { read: 0, written: 0 })
}

describe('budget (TC-24)', () => {
  it('runs a day of checks, syncs, and lookups for 50 sites within the budget', { timeout: 600_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const sites = []
    for (let i = 0; i < SITES; i++) {
      const site = fakeSite(`s${i}.example.com`)
      await connect(site, await addSite(cookie, `Situs ${i}`), `s${i}.example.com`)
      sites.push(site)
    }
    const calls = vi.mocked(globalThis.fetch)
    // The fake sites answer at once, but each request's timeout stays set for 15 to 30 s of real time: a day run in a
    // few seconds would reach workerd's 10,000 active timeouts. A deployed alarm ends its own.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => new AbortController().signal)
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.now() + MONITOR_LIMITS.dayMs
    const end = start + MONITOR_LIMITS.dayMs
    vi.setSystemTime(start)
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(start))
    const rows = await countRows()
    const before = calls.mock.calls.length
    const syncsBefore = sites.reduce((n, s) => n + s.actions.filter(a => a === 'state').length, 0)

    let alarms = 0
    let busiest = 0
    for (;;) {
      const at = await runInDurableObject(main(), (_, state) => state.storage.getAlarm())
      if (at === null || at >= end) break
      vi.setSystemTime(Math.max(at, Date.now()))
      const sent = calls.mock.calls.length
      await runDurableObjectAlarm(main())
      busiest = Math.max(busiest, calls.mock.calls.length - sent)
      alarms++
    }

    const used = rows()
    const [{ checks }] = await raw<{ checks: number }>('SELECT sum(checks) AS checks FROM mon_daily')
    const syncs = sites.reduce((n, s) => n + s.actions.filter(a => a === 'state').length, 0) - syncsBefore
    const report = { alarms, requests: calls.mock.calls.length - before, busiest, checks, syncs, ...used }
    console.info('TC-24', report)

    // Every site is checked every 5 minutes and synced once.
    expect(checks).toBeGreaterThanOrEqual(SITES * 287)
    expect(syncs).toBe(SITES)
    expect(await raw("SELECT id FROM sit_jobs WHERE status = 'failed'")).toEqual([])
    // SPEC section 13: about 29,000 rows written and at most 1,440 alarms a day; the limits are 100,000 rows written
    // and requests, and 5 million rows read. No alarm sends more than its 40 requests.
    expect(alarms).toBeLessThanOrEqual(1440)
    expect(used.written).toBeLessThan(35_000)
    expect(used.read).toBeLessThan(1_000_000)
    expect(busiest).toBeLessThanOrEqual(40)
  })
})
