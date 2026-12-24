import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { updateCorrection } from '@/features/reports/corrections'
import type { ImportAttendance, ImportBatch, ImportLeave, ImportOvertime, ImportResult } from '@/features/legacy/contract'
import { importBatch } from '@/features/legacy/server'
import { getDashboard } from '@/features/reports/server'
import { monthRecap } from '@/features/reports/recap'
import { buildDemo } from '../../../scripts/demo-data'
import { bootstrapAdmin, call, cookieOf } from './test-helpers'

const PASSWORD = 'Karyawan-demo-1!'
const passwordHash = bcrypt.hashSync(PASSWORD, 4)
const rowsOf = <T>(batches: ImportBatch[], kind: 'attendance' | 'overtime' | 'leave') => batches.flatMap((batch): unknown[] => (batch.kind === kind ? batch.rows : [])) as T[]
const run = <T>(fn: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))

// Thursday morning, a Sunday, New Year's Day (a holiday), just after midnight on the first of March (WIB), and late evening.
const MOMENTS = ['2026-12-24T02:00:00Z', '2026-12-20T05:00:00Z', '2027-01-01T03:00:00Z', '2027-02-28T17:05:00Z', '2026-11-12T16:30:00Z'].map((iso) => new Date(iso))

describe('demo data', () => {
  it('never lies in the future and starts on the first of the month two months back', () => {
    for (const now of MOMENTS) {
      const { batches, from, today } = buildDemo({ now, passwordHash })
      const attendance = rowsOf<ImportAttendance>(batches, 'attendance')
      const instants = [
        ...attendance.flatMap((row) => [row.check_in_at, row.check_out_at]),
        ...rowsOf<ImportOvertime>(batches, 'overtime').flatMap((row) => [row.start_at, row.end_at]),
        ...rowsOf<ImportLeave>(batches, 'leave').flatMap((row) => [row.created_at, row.decided_at]),
      ].filter((value) => value !== null)
      expect(instants.filter((value) => Date.parse(value) > now.getTime())).toEqual([])
      expect(attendance.every((row) => row.date >= from && row.date <= today)).toBe(true)
      expect(attendance.length).toBeGreaterThan(500)
    }
    expect(MOMENTS.map((now) => buildDemo({ now, passwordHash }).from)).toEqual(['2026-10-01', '2026-10-01', '2026-11-01', '2027-01-01', '2026-09-01'])
  })

  it('is accepted whole by the import at any moment, and a second run adds nothing', async () => {
    const { batches } = buildDemo({ now: MOMENTS[3]!, passwordHash })
    const first = await run((storage) => batches.map((batch) => importBatch(storage, batch) as ImportResult))
    expect(first.flatMap((result) => result.problems)).toEqual([])
    expect(first.reduce((sum, result) => sum + result.skipped, 0)).toBe(0)
    const second = await run((storage) => batches.map((batch) => importBatch(storage, batch) as ImportResult))
    expect(second.reduce((sum, result) => sum + result.created, 0)).toBe(0)
  })

  it('shows every kind of day, with the minutes the app itself computes', async () => {
    const now = MOMENTS[0]!
    const { id: adminId } = await (await bootstrapAdmin(), run(({ sql }) => sql.exec<{ id: number }>('SELECT id FROM users').one()))
    const { batches } = buildDemo({ now, passwordHash })
    const recap = await run((storage) => { for (const batch of batches) importBatch(storage, batch); return ['2026-10', '2026-11', '2026-12'].map((month) => monthRecap(storage.sql, month, now)) })
    const total = (key: 'late' | 'early_min' | 'no_check_out' | 'missing' | 'present_day_off' | 'overtime_min' | 'incidental_min') => recap.reduce((sum, { rows }) => sum + rows.reduce((inner, row) => inner + row[key], 0), 0)
    for (const key of ['late', 'early_min', 'no_check_out', 'missing', 'present_day_off', 'overtime_min', 'incidental_min'] as const) expect(total(key), key).toBeGreaterThan(0)
    const of = (month: number, username: string) => recap[month]!.rows.find((row) => row.username === username)
    expect(of(2, 'nadia')!.work_days).toBeLessThan(of(2, 'andi')!.work_days) // joined on the way
    expect(of(0, 'hendra')).toMatchObject({ active: false })
    expect(of(2, 'hendra')).toBeUndefined()
    const today = await run(({ sql }) => getDashboard(sql, now))
    expect(today).toMatchObject({ total: 12, present: 6, late: 1, still_in: 6, on_leave: 1, absent: 5, pending_leave: 3 }) // 09:00: the morning shift is in

    // Move rows by a minute and back: the server recomputes everything it stores about the hours.
    const changed = await run((storage) => {
      const read = () => storage.sql.exec<Record<string, number | string | null>>('SELECT id, date, check_in_at, check_out_at, late, late_min, early_min, overtime_min FROM attendance WHERE check_out_at IS NOT NULL ORDER BY id').toArray().filter((_, i) => i % 7 === 0)
      const before = read()
      const local = (iso: unknown, minutes = 0) => new Date(Date.parse(String(iso)) + (420 + minutes) * 60_000).toISOString().slice(0, 16)
      for (const row of before) for (const shift of [-1, 0]) {
        const result = updateCorrection(storage, adminId, Number(row.id), { check_in: local(row.check_in_at, shift), check_out: local(row.check_out_at), note: 'uji' }, now)
        if ('error' in result) throw new Error(`${row.date}: ${result.error}`)
      }
      const after = read()
      return { rows: before.length, different: before.filter((row, i) => JSON.stringify(row) !== JSON.stringify(after[i])) }
    })
    expect(changed.rows).toBeGreaterThan(80)
    expect(changed.different).toEqual([])
  })

  it('lets a demo employee sign in with the starting password, which must then be replaced', async () => {
    await bootstrapAdmin()
    const { batches } = buildDemo({ now: MOMENTS[0]!, passwordHash })
    await run((storage) => { for (const batch of batches.slice(0, 2)) importBatch(storage, batch) })
    const login = (username: string) => call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } })
    const response = await login('andi')
    expect(response.status).toBe(200)
    expect((await call('/api/attendance/today', { cookie: cookieOf(response) })).status).toBe(403)
    expect((await login('hendra')).status).toBe(401) // left the company
  })
})

describe('import of leave requests', () => {
  const leave: ImportLeave = { username: 'andi', type: 'sick', start_date: '2026-12-01', end_date: '2026-12-02', reason: 'Demam', status: 'approved', created_at: '2026-12-01T00:00:00.000Z', decided_at: '2026-12-01T02:00:00.000Z' }
  const send = (...rows: unknown[]) => run((storage) => {
    for (const batch of buildDemo({ now: MOMENTS[4]!, passwordHash }).batches.slice(0, 2)) importBatch(storage, batch)
    return importBatch(storage, { kind: 'leave', rows }) as ImportResult
  })

  it('refuses rows that are malformed and skips ones that overlap', async () => {
    expect(await send(leave)).toMatchObject({ created: 1, skipped: 0 })
    expect(await send(leave, { ...leave, type: 'annual', start_date: '2026-12-02', end_date: '2026-12-03' })).toMatchObject({ created: 0, skipped: 2, problems: [] })
    const bad = [{ ...leave, username: 'nobody' }, { ...leave, status: 'maybe' }, { ...leave, status: 'pending' }, { ...leave, decided_at: null }, { ...leave, created_at: 'today' }, { ...leave, end_date: '2026-11-01' }]
    const result = await send(...bad)
    expect(result).toMatchObject({ created: 0, skipped: bad.length })
    expect(result.problems).toHaveLength(bad.length)
  })
})

describe('POST /api/admin/import (development only)', () => {
  it('is for admins, and applies a batch', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const { batches } = buildDemo({ now: MOMENTS[0]!, passwordHash })
    const send = (body: unknown, cookie?: string) => call('/api/admin/import', { method: 'POST', body, cookie })
    expect((await send(batches[0])).status).toBe(401)
    expect(await (await send(batches[0], admin)).json()).toMatchObject({ kind: 'master', created: 5 + 10 })
    expect((await send({ kind: 'nothing' }, admin)).status).toBe(400)
  })
})
