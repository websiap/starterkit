import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { checkIn, checkOut, getToday } from '@/features/attendance/server'
import type { AttendanceRecord } from '@/features/attendance/contract'
import type { OvertimeRecord } from '@/features/overtime/contract'
import { checkOutWithOvertime, currentOvertime, startOvertime } from '@/features/overtime/server'
import { call, jpegDataUrl } from './test-helpers'
import { far, near, punch, setupTeam } from './team'

// The employee's home screen: which shift a punch belongs to around midnight, and closing overtime together with the check-out.
// Times are Jakarta (UTC+7).

const run = <T>(work: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => work(storage)) as Promise<T>
const at = (local: string) => new Date(`2026-11-${local}:00+07:00`)
const keys = async (prefix: string) => (await env.FILES.list({ prefix })).objects.map((object) => object.key)
const start = (sql: SqlStorage, userId: number, when: Date) => startOvertime(sql, userId, near, 'ot-start', { instruction: 'Stok opname', detail: '' }, when) as OvertimeRecord

describe('the day the home screen shows', () => {
  it('names the shift a punch belongs to, and says when a night shift is complete', async () => {
    const { aliceId } = await setupTeam()
    await run(({ sql }) => {
      sql.exec("UPDATE shifts SET start_time = '22:00', end_time = '06:00'")
      const today = (local: string) => getToday(sql, aliceId, at(local))
      expect(today('12T21:50')).toMatchObject({ date: '2026-11-12', work_date: '2026-11-12', record: null, previous: null })
      expect(today('13T00:20')).toMatchObject({ date: '2026-11-13', work_date: '2026-11-12', record: null }) // late for last night
      checkIn(sql, aliceId, near, 'in', at('12T21:50'))
      expect(today('13T08:15')).toMatchObject({ date: '2026-11-13', record: { date: '2026-11-12', check_out_at: null }, previous: null })
      checkOut(sql, aliceId, near, 'out', at('13T08:15'))
      // The next shift is tonight's: without `previous` nothing would tell the employee that the night was recorded.
      expect(today('13T08:16')).toMatchObject({ work_date: '2026-11-13', record: null, previous: { date: '2026-11-12', check_in_at: at('12T21:50').toISOString(), check_out_at: at('13T08:15').toISOString() } })
      expect(today('13T20:16').previous).toBeNull()
    })
  })

  it('does not mention yesterday to someone on a day shift', async () => {
    const { aliceId } = await setupTeam()
    await run(({ sql }) => {
      sql.exec("UPDATE shifts SET start_time = '08:00', end_time = '16:00'")
      checkIn(sql, aliceId, near, 'in', at('12T08:00')); checkOut(sql, aliceId, near, 'out', at('12T16:00'))
      expect(getToday(sql, aliceId, at('12T17:00'))).toMatchObject({ record: { date: '2026-11-12' }, previous: null })
      expect(getToday(sql, aliceId, at('13T07:50'))).toMatchObject({ record: null, previous: null })
    })
  })
})

describe('check-out that finishes overtime', () => {
  it('closes both at the same moment, each with its own copy of the selfie', async () => {
    const { alice, aliceId } = await setupTeam()
    expect((await punch('check-in', alice, { ...near, photo: jpegDataUrl() })).status).toBe(201)
    expect((await call('/api/overtime/start', { method: 'POST', cookie: alice, body: { ...near, photo: jpegDataUrl(), instruction: 'Stok opname' } })).status).toBe(201)
    const response = await punch('check-out', alice, { ...near, photo: jpegDataUrl(), finish_overtime: true })
    expect(response.status).toBe(200)
    const { check_out_at } = await response.json<AttendanceRecord>()
    const { record } = await (await call('/api/overtime/today', { cookie: alice })).json<{ record: OvertimeRecord }>()
    expect(record).toMatchObject({ end_at: check_out_at, end_photo: true })
    const stored = await run(({ sql }) => [sql.exec<{ key: string }>('SELECT check_out_photo AS key FROM attendance WHERE user_id = ?', aliceId).one().key, sql.exec<{ key: string }>('SELECT end_photo AS key FROM incidental_work WHERE user_id = ?', aliceId).one().key])
    expect(await keys('attendance/')).toContain(stored[0])
    expect(await keys('overtime/')).toContain(stored[1])
    expect(stored[0]).not.toBe(stored[1])
  })

  it('leaves the overtime running when the employee does not ask', async () => {
    const { alice } = await setupTeam()
    await punch('check-in', alice, { ...near, photo: jpegDataUrl() })
    await call('/api/overtime/start', { method: 'POST', cookie: alice, body: { ...near, photo: jpegDataUrl(), instruction: 'x' } })
    expect((await punch('check-out', alice, { ...near, photo: jpegDataUrl(), finish_overtime: 'yes' })).status).toBe(200)
    expect((await (await call('/api/overtime/today', { cookie: alice })).json<{ record: OvertimeRecord }>()).record.end_at).toBeNull()
  })

  it('does neither when one cannot be done, and keeps no photo', async () => {
    const { alice, aliceId } = await setupTeam()
    await punch('check-in', alice, { ...near, photo: jpegDataUrl() })
    const both = { ...near, photo: jpegDataUrl(), finish_overtime: true }
    expect((await punch('check-out', alice, both)).status).toBe(409) // no overtime runs
    await call('/api/overtime/start', { method: 'POST', cookie: alice, body: { ...near, photo: jpegDataUrl(), instruction: 'x' } })
    expect((await punch('check-out', alice, { ...both, ...far })).status).toBe(403)
    expect([(await keys('attendance/')).length, (await keys('overtime/')).length]).toEqual([1, 1])
    await run(({ sql }) => {
      expect(sql.exec('SELECT 1 FROM attendance WHERE user_id = ? AND check_out_at IS NULL', aliceId).toArray()).toHaveLength(1)
      expect(sql.exec('SELECT 1 FROM incidental_work WHERE user_id = ? AND end_at IS NULL', aliceId).toArray()).toHaveLength(1)
    })
  })

  it('needs an open check-in, and ignores overtime forgotten long ago', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      start(sql, aliceId, at('12T10:00'))
      expect(checkOutWithOvertime(storage, aliceId, near, 'a', 'b', at('12T12:00'))).toMatchObject({ status: 409 })
      expect(currentOvertime(sql, aliceId, '2026-11-12', at('12T12:00'))?.end_at).toBeNull()
      checkIn(sql, aliceId, near, 'in', at('13T08:00'))
      expect(checkOutWithOvertime(storage, aliceId, near, 'a', 'b', at('13T16:00'))).toMatchObject({ status: 409 })
    })
  })
})
