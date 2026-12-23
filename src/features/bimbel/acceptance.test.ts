import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { PASSWORD, call } from '../../../tests/helpers'
import { dumpChunks } from '@/features/backup/dump'
import type { InvoiceDetail, Me, StudentCard } from './contract'
import { SeedError, seedDemo, type Send } from './seed'
import { api, json, moneyProblemsIn, newBranch, newStaff, newTeacher, setRules, teacherSession, withSql } from './test-support'

// Release acceptance (PLAN phase 9): what no single feature test covers.

const inObject = <R>(name: string, callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => callback(state.storage))

describe('SPEC §10: access', () => {
  it('TC-03: a branch admin changing programs or prices, or opening settings, the audit log or the branches gets 403', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const cookie = await newStaff(a, 'admin-a', branch)
    for (const path of ['/api/admin/settings', '/api/admin/settings/bimbel', '/api/bimbel/audit', '/api/bimbel/branches', '/api/bimbel/billing', '/api/admin/users', '/api/admin/backup']) {
      expect((await a.get(path, cookie)).status, path).toBe(403)
    }
    expect((await a.put('/api/admin/settings/bimbel', { changes: { 'bimbel.teacherQuota': 20 } }, cookie)).status).toBe(403)
    expect((await a.post('/api/bimbel/programs', { name: 'Baru' }, cookie)).status).toBe(403)
    expect((await a.post('/api/bimbel/fee-items/1/prices', { gradeMin: 0, gradeMax: 12, amount: 1, validFrom: '2026-01-01' }, cookie)).status).toBe(403)
  })

  it('TC-15: a teacher’s session never lists another branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB'); await newBranch(a, 'CCC')
    const teacher = await newTeacher(a, [one, two])
    const cookie = await teacherSession(a, teacher.id, 'bu-sari')
    const me = await json<Me>(await a.get('/api/bimbel/me', cookie))
    expect(me.branches.map(branch => branch.code)).toEqual(['AAA', 'BBB'])
    expect(JSON.stringify(await (await a.get('/api/bimbel/me/students', cookie)).json())).not.toContain('CCC')
    for (const path of ['/api/bimbel/branches', '/api/bimbel/students', '/api/bimbel/teachers', '/api/bimbel/invoices', '/api/bimbel/programs', '/api/bimbel/cash', '/api/bimbel/sessions', '/api/bimbel/kiosks', '/api/bimbel/audit']) {
      expect((await a.get(path, cookie)).status, path).toBe(403)
    }
  })

  it('answers 401 without a session on every plugin API route', async () => {
    const a = await api()
    for (const path of ['/api/bimbel/me', '/api/bimbel/students', '/api/bimbel/invoices', '/api/bimbel/cash', '/api/bimbel/dashboard', '/api/bimbel/attendance/today', '/api/bimbel/kiosks']) {
      expect((await call(path)).status, path).toBe(401)
    }
    expect((await call('/api/bimbel/students', { method: 'POST', body: {} })).status).toBe(401)
    expect(a.admin).toBeTruthy()
  })
})

describe('backup and restore of a seeded database', () => {
  it('restores every bimbel table except pending kiosk requests, and the alarm after the restore does not generate twice', async () => {
    const a = await api()
    const send: Send = async (method, path, body, allow = []) => {
      const response = await call(path, { method, body, cookie: a.admin })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok && !allow.includes(response.status)) throw new SeedError(`${method} ${path} → ${response.status}: ${data?.error ?? text}`)
      return { ...data, __status: response.status }
    }
    await seedDemo(send, PASSWORD)
    // A pending kiosk request lives only for minutes and is left out of backups.
    expect((await call('/api/kiosk/pair', { method: 'POST', body: {} })).status).toBe(200)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_kiosk_pairings').toArray().length)).toBe(1)
    expect((await a.put('/api/bimbel/billing', { autoBilling: true, billingDay: 5 })).status).toBe(200)

    const voidable = await withSql(sql => ({
      payment: sql.exec<{ id: number }>('SELECT id FROM bimbel_payments ORDER BY id LIMIT 1').one().id, invoice: sql.exec<{ id: number }>('SELECT id FROM bimbel_invoices WHERE paid = 0 AND owed > 0 ORDER BY id LIMIT 1').one().id,
    }))
    expect((await a.post(`/api/bimbel/receipts/${voidable.payment}/void`, { reason: 'Salah catat' })).status).toBe(200)
    expect((await a.post(`/api/bimbel/invoices/${voidable.invoice}/void`, { reason: 'Salah', again: false })).status).toBe(200)

    // Phase B: a deposit, used and paid out in part, a credit note on a paid line, a discount and a leave.
    const ok = async (response: Response) => { expect(response.status, await response.clone().text()).toBeLessThan(300); return response }
    const open = await withSql(sql => sql.exec<{ id: number; student_id: number }>("SELECT x.id, x.student_id FROM bimbel_invoices x JOIN bimbel_students s ON s.id = x.student_id WHERE x.owed > 30000 AND s.status = 'aktif' ORDER BY x.id LIMIT 1").one())
    const student = `/api/bimbel/students/${open.student_id}`
    await ok(await a.post(`${student}/pay`, { payerName: '', method: 'tunai', invoices: [], received: 50000, toBalance: true }))
    await ok(await a.post(`${student}/use-balance`, { invoices: [{ invoiceId: open.id, amount: 30000 }] }))
    await ok(await a.post(`${student}/refund`, { amount: 10000 }))
    const { lines } = await json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${open.id}`))
    await ok(await a.post(`/api/bimbel/invoice-lines/${lines[0]!.id}/credit-notes`, { amount: lines[0]!.amount - 1000, reason: 'Libur' }))
    const card = await json<StudentCard>(await a.get(`${student}/card`))
    const fee = card.enrollments.filter(enrollment => enrollment.status === 'aktif').flatMap(enrollment => enrollment.fees).find(item => item.planType !== 'one_time' && item.amount !== null)!
    const discount = await json<{ id: number }>(await ok(await a.post('/api/bimbel/discounts', { name: 'Anak guru', kind: 'percent', value: 20, active: true })))
    const month = card.invoices[0]!.issuedOn.slice(0, 7)
    await ok(await a.post(`/api/bimbel/enrollment-fees/${fee.id}/discounts`, { discountId: discount.id, from: month }))
    await ok(await a.post(`${student}/status`, { status: 'cuti' }))
    await setRules(a, { verifyTransfers: true, uniqueCode: true })
    const unpaid = await withSql(sql => sql.exec<{ id: number; student_id: number }>('SELECT id, student_id FROM bimbel_invoices WHERE owed > 0 ORDER BY id LIMIT 1').one())
    await ok(await a.post(`/api/bimbel/students/${unpaid.student_id}/transfer-request`, { invoices: [unpaid.id] }))

    const names = await withSql(sql => sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bimbel_%' ORDER BY name").toArray().map(row => row.name))
    const literal = (column: string) => `CASE typeof("${column}") WHEN 'real' THEN printf('%!.17g', "${column}") ELSE quote("${column}") END`
    const rows = (sql: SqlStorage, table: string) => {
      const columns = sql.exec<{ name: string }>(`PRAGMA table_info("${table}")`).toArray().map(row => row.name)
      return [...sql.exec(`SELECT ${columns.map(literal).join(', ')} FROM "${table}"`).raw()].map(row => JSON.stringify(row)).sort()
    }
    const before = await inObject('main', storage => Object.fromEntries(names.map(name => [name, rows(storage.sql, name)])))
    // Every table of programs and invoices holds rows, a voided receipt and a voided invoice included, so equal means kept.
    for (const name of ['programs', 'fee_items', 'fee_prices', 'enrollments', 'enrollment_fees', 'invoices', 'invoice_lines', 'invoice_counters', 'payments', 'allocations', 'receipt_counters', 'cash', 'billing_runs', 'balance', 'credit_notes', 'discounts', 'enrollment_fee_discounts', 'enrollment_pauses', 'transfer_requests', 'transfer_request_invoices']) {
      expect(before[`bimbel_${name}`]?.length, name).toBeGreaterThan(0)
    }
    const settingsBefore = await inObject('main', storage => rows(storage.sql, 'settings'))
    const chunks = await inObject('main', storage => [...dumpChunks(storage.sql, { appName: 'Bimbel', username: 'owner', now: new Date('2026-11-25T00:00:00Z'), chunkRows: 10 })])
    const dump = chunks.join('')
    expect(dump).toContain('CREATE TABLE bimbel_kiosk_pairings')
    expect(dump).not.toMatch(/INSERT INTO "?bimbel_kiosk_pairings"?/)

    await inObject('bimbel-restore', async (storage) => {
      await storage.deleteAll()
    })
    await inObject('bimbel-restore', (storage) => {
      // Chunk by chunk: one statement text for the whole dump would be too long for the database.
      storage.transactionSync(() => {
        storage.sql.exec('PRAGMA defer_foreign_keys = ON')
        // All tables before any row: 0005 made older tables point at newer ones. `sqlite3` loads the file as it is, with foreign keys off.
        const isTable = (chunk: string) => chunk.startsWith('CREATE TABLE')
        for (const chunk of [...chunks.filter(isTable), ...chunks.filter(chunk => !isTable(chunk))]) {
          const body = chunk.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
          if (body.replace(/^--.*$/gm, '').trim()) storage.sql.exec(body)
        }
      })
    })
    const after = await inObject('bimbel-restore', storage => Object.fromEntries(names.map(name => [name, rows(storage.sql, name)])))
    for (const name of names) {
      if (name === 'bimbel_kiosk_pairings') expect(after[name], name).toEqual([])
      else expect(after[name], name).toEqual(before[name])
    }
    expect(await inObject('bimbel-restore', storage => rows(storage.sql, 'settings'))).toEqual(settingsBefore)

    // The money still adds up, and the links between the tables hold.
    expect(await inObject('bimbel-restore', storage => [storage.sql.exec('PRAGMA foreign_key_check').toArray(), moneyProblemsIn(storage.sql)])).toEqual([[], []])

    // The restored database remembers that this month was generated, so the alarm that runs next generates nothing.
    const counts = (storage: DurableObjectStorage) => ({ invoices: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_invoices').one().n, runs: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_billing_runs').one().n })
    const restored = await inObject('bimbel-restore', counts)
    await runInDurableObject(env.DB.get(env.DB.idFromName('bimbel-restore')), async (instance) => { await (instance as unknown as { alarm(): Promise<void> }).alarm() })
    expect(await inObject('bimbel-restore', counts)).toEqual(restored)
    await inObject('bimbel-restore', storage => storage.deleteAll())
  }, 120_000)
})
