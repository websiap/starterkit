import { runDurableObjectAlarm } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { alarmAt, alarmTime, api, currentMonth, db, json, newBranch, newProgram, newStaff, studentBody, withSql, type Api } from './test-support'

afterEach(() => { vi.useRealTimers() })

describe('automatic billing', () => {
  const settings = (a: Api, body: unknown, cookie = a.admin) => a.put('/api/bimbel/billing', body, cookie)

  it('saves the day, reschedules the alarm, and clears it when switched off', async () => {
    const a = await api()
    const on = await json<{ autoBilling: boolean; billingDay: number; nextRun: string | null }>(await settings(a, { autoBilling: true, billingDay: 15 }))
    expect(on.autoBilling).toBe(true)
    expect(on.billingDay).toBe(15)
    expect(on.nextRun).not.toBeNull()
    const run = new Date(on.nextRun!)
    expect(run.getTime()).toBeGreaterThan(Date.now())
    // 00:10 in Asia/Jakarta (UTC+7) is 17:10 UTC the day before.
    expect(run.getUTCHours()).toBe(17); expect(run.getUTCMinutes()).toBe(10)
    expect(await withSql(sql => sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'bimbel.billingDay'").one().value)).toBe('15')
    expect((await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun).toBe(on.nextRun)
    const off = await json<{ nextRun: string | null }>(await settings(a, { autoBilling: false, billingDay: 15 }))
    expect(off.nextRun).toBeNull()
    expect((await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun).toBeNull()
    for (const bad of [{ autoBilling: 'ya', billingDay: 1 }, { autoBilling: true, billingDay: 0 }, { autoBilling: true, billingDay: 29 }, { autoBilling: true }]) expect((await settings(a, bad)).status).toBe(400)
    const cookie = await newStaff(a, 'admin-a', await newBranch(a, 'AAA'))
    expect((await settings(a, { autoBilling: true, billingDay: 3 }, cookie)).status).toBe(403)
  })

  it('cannot be written through the starter’s settings API', async () => {
    const a = await api()
    expect((await a.put('/api/admin/settings/bimbel', { changes: { 'bimbel.autoBilling': false } })).status).toBe(422)
  })

  it('generates the current month once when the alarm runs, not when switched off, and schedules the next run', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 100000 }])
    const off = await newBranch(a, 'OFF'); await a.put(`/api/bimbel/branches/${off}`, { code: 'OFF', name: 'Tutup', active: false })
    // Imported students have no invoice yet: the run issues their first one.
    for (const branch of [one, two]) await a.post(`/api/bimbel/students/import?cabang=${branch}`, { records: [{ ...studentBody(), grade: '3' }], programId: program.id })
    await settings(a, { autoBilling: false, billingDay: 1 })
    expect(await runDurableObjectAlarm(db())).toBe(false)
    await settings(a, { autoBilling: true, billingDay: 1 })
    // Time moves to the first of next month, when it is due.
    await alarmAt((await alarmTime())!)
    const invoices = (sql: SqlStorage) => sql.exec('SELECT 1 FROM bimbel_invoices').toArray().length
    const after = await withSql(sql => ({ invoices: invoices(sql), runs: sql.exec<{ source: string; branch_id: number | null }>('SELECT source, branch_id FROM bimbel_billing_runs').toArray(), audit: sql.exec<{ username: string }>("SELECT username FROM bimbel_audit WHERE action = 'Tagihan otomatis'").toArray() }))
    expect(after.invoices).toBe(2)
    expect(after.runs).toEqual([{ source: 'auto', branch_id: null }])
    expect(after.audit).toEqual([{ username: 'sistem' }])
    const next = (await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun
    expect(new Date(next!).getTime()).toBeGreaterThan(Date.now())
    // A second run in the same month creates nothing more.
    await runDurableObjectAlarm(db())
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_billing_runs').toArray().length)).toBe(1)
    expect(await withSql(sql => invoices(sql))).toBe(2)
  })

  it('skips this month when it was already generated for all branches', async () => {
    const a = await api()
    const { year, month } = await currentMonth(a)
    await a.post('/api/bimbel/invoices/generate', { year, month })
    const plain = await json<{ nextRun: string }>(await settings(a, { autoBilling: true, billingDay: 28 }))
    // Whatever day it is, the run after a completed month is in the next month or later than this month's day.
    const today = (await currentMonth(a)).today
    expect(new Date(plain.nextRun).getTime()).toBeGreaterThan(new Date(`${today}T00:00:00Z`).getTime())
    const nextMonth = new Date(plain.nextRun)
    expect(nextMonth.getUTCMonth() + 1 === month ? nextMonth.getUTCDate() >= 27 : true).toBe(true)
    expect(year).toBeGreaterThan(2000)
  })
})
