import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { rpcMethods } from '@/server/db'
import plugin from './plugin'
import type { Me } from './contract'
import { withSql, world } from './test-support'

describe('migration and plugin', () => {
  it('creates the tables and the system payment methods', async () => {
    await world()
    const tables = await withSql(sql => sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'schoolpay_%' ORDER BY name").toArray().map(row => row.name))
    expect(tables).toEqual([
      'schoolpay_academic_years', 'schoolpay_audit', 'schoolpay_classes', 'schoolpay_counters', 'schoolpay_enrollments', 'schoolpay_guardians', 'schoolpay_invoice_lines',
      'schoolpay_invoices', 'schoolpay_methods', 'schoolpay_payment_request_lines', 'schoolpay_payment_requests', 'schoolpay_payment_types', 'schoolpay_savings', 'schoolpay_scholarship_categories', 'schoolpay_scholarships',
      'schoolpay_staff', 'schoolpay_state', 'schoolpay_students', 'schoolpay_transaction_lines', 'schoolpay_transactions', 'schoolpay_type_grade_tariffs',
    ])
    const methods = await withSql(sql => sql.exec<{ kind: string }>('SELECT kind FROM schoolpay_methods ORDER BY sort').toArray().map(row => row.kind))
    expect(methods).toEqual(['cash', 'savings', 'offset'])
    await expect(withSql(sql => sql.exec("INSERT INTO schoolpay_methods (name, kind) VALUES ('Tabungan 2', 'savings')"))).rejects.toThrow()
  })

  it('prefixes every RPC method and migration with the plugin name', () => {
    for (const name of Object.keys(plugin.rpc)) expect(name.startsWith('schoolpay')).toBe(true)
    for (const migration of plugin.migrations) expect(migration.name.startsWith('schoolpay_')).toBe(true)
    expect(rpcMethods()).toContain('schoolpayMe')
  })

  it('keeps one active academic year and one line per invoice month', async () => {
    await world()
    await withSql(sql => sql.exec("INSERT INTO schoolpay_academic_years (name, start_year, active) VALUES ('2026/2027', 2026, 1)"))
    await expect(withSql(sql => sql.exec("INSERT INTO schoolpay_academic_years (name, start_year, active) VALUES ('2027/2028', 2027, 1)"))).rejects.toThrow()
    await withSql(sql => {
      sql.exec("INSERT INTO schoolpay_students (nis, name) VALUES ('1', 'A')")
      sql.exec("INSERT INTO schoolpay_payment_types (year_id, name, kind, amount) VALUES (1, 'Uang Gedung', 'once', 100)")
      sql.exec('INSERT INTO schoolpay_invoices (student_id, type_id) VALUES (1, 1)')
      sql.exec('INSERT INTO schoolpay_invoice_lines (invoice_id, month, base_tariff, tariff) VALUES (1, NULL, 100, 100)')
    })
    await expect(withSql(sql => sql.exec('INSERT INTO schoolpay_invoice_lines (invoice_id, month, base_tariff, tariff) VALUES (1, NULL, 100, 100)'))).rejects.toThrow()
  })

  it('keeps the audit log append only', async () => {
    await world()
    await withSql(sql => sql.exec("INSERT INTO schoolpay_audit (action) VALUES ('test')"))
    await expect(withSql(sql => sql.exec("UPDATE schoolpay_audit SET action = 'x'"))).rejects.toThrow()
    await expect(withSql(sql => sql.exec('DELETE FROM schoolpay_audit'))).rejects.toThrow()
  })
})

describe('who the actor is', () => {
  it('needs a session', async () => {
    expect((await call('/api/schoolpay/me')).status).toBe(401)
  })

  it('makes the admin the bendahara, a staff member a kasir, and anyone else nobody', async () => {
    const w = await world()
    const me = async (cookie: string) => (await w.get('/api/schoolpay/me', cookie)).json<Me>()
    expect(await me(w.admin)).toMatchObject({ role: 'bendahara' })
    expect(await me((await w.member('rina', true)).cookie)).toMatchObject({ role: 'kasir' })
    expect(await me((await w.member('tamu')).cookie)).toMatchObject({ role: null })
  })
})
