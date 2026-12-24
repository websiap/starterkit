import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { rpcMethods } from '@/server/db'
import { db, insertBranch, withSql, world } from './test-support'
import plugin from './plugin'
import type { Me } from './contract'

const me = async (cookie: string) => (await call('/api/bimbel/me', { cookie })).json<Me>()

describe('migration and plugin', () => {
  it('creates every table and keeps only pending kiosk requests out of backups', async () => {
    await world()
    const tables = await withSql(sql => sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bimbel_%' ORDER BY name").toArray().map(row => row.name))
    expect(tables).toEqual([
      'bimbel_allocations', 'bimbel_attendance', 'bimbel_audit', 'bimbel_balance', 'bimbel_billing_runs', 'bimbel_branches', 'bimbel_cash', 'bimbel_credit_notes', 'bimbel_discounts',
      'bimbel_enrollment_fee_discounts', 'bimbel_enrollment_fees', 'bimbel_enrollment_pauses', 'bimbel_enrollments', 'bimbel_fee_items', 'bimbel_fee_prices', 'bimbel_invoice_counters', 'bimbel_invoice_lines', 'bimbel_invoices',
      'bimbel_kiosk_pairings', 'bimbel_kiosks', 'bimbel_payments', 'bimbel_programs', 'bimbel_promotions', 'bimbel_receipt_counters', 'bimbel_session_lots', 'bimbel_sessions', 'bimbel_staff', 'bimbel_student_attendance', 'bimbel_student_promotions', 'bimbel_students',
      'bimbel_teacher_branches', 'bimbel_teacher_levels', 'bimbel_teachers', 'bimbel_transfer_request_invoices', 'bimbel_transfer_requests',
    ])
    expect(plugin.rowlessTables).toEqual(['bimbel_kiosk_pairings'])
  })

  it('prefixes every RPC method with the plugin name', () => {
    for (const name of Object.keys(plugin.rpc)) expect(name.startsWith('bimbel')).toBe(true)
    expect(rpcMethods()).toContain('bimbelMe')
  })

  it('wraps every writing kiosk method in write(...) and keeps the kiosk routes public', async () => {
    expect(plugin.rpc.bimbelKioskState.kind).toBe('write')
    expect(plugin.rpc.bimbelKioskPair.kind).toBe('write')
    expect(plugin.rpc.bimbelKioskApprove.kind).toBe('write')
    expect(plugin.rpc.bimbelKioskRevoke.kind).toBe('write')
    expect(plugin.rpc.bimbelScan.kind).toBe('write')
    const routes = import.meta.glob<{ access?: string }>('./routes/api/kiosk/*.ts', { eager: true })
    expect(Object.keys(routes).sort()).toEqual(['./routes/api/kiosk/pair.ts', './routes/api/kiosk/state.ts'])
    for (const route of Object.values(routes)) expect(route.access).toBe('public')
    const others = import.meta.glob<{ access?: string }>('./routes/api/bimbel/**/*.ts', { eager: true })
    for (const [path, route] of Object.entries(others)) expect(route.access, path).toBeUndefined()
  })

  it('keeps the audit log append only', async () => {
    await world()
    await withSql(sql => sql.exec("INSERT INTO bimbel_audit (action) VALUES ('test')"))
    await expect(withSql(sql => sql.exec("UPDATE bimbel_audit SET action = 'x'"))).rejects.toThrow()
    await expect(withSql(sql => sql.exec('DELETE FROM bimbel_audit'))).rejects.toThrow()
  })
})

describe('who the actor is', () => {
  it('needs a session', async () => {
    expect((await call('/api/bimbel/me')).status).toBe(401)
  })

  it('treats a core admin as the central admin and lists every branch', async () => {
    const { admin } = await world()
    await insertBranch('AAA', 'Cabang A')
    await insertBranch('BBB', 'Cabang B')
    const result = await me(admin)
    expect(result.role).toBe('pusat')
    expect(result.branches.map(branch => branch.code)).toEqual(['AAA', 'BBB'])
  })

  it('leaves a member with no link without a role', async () => {
    const { member } = await world()
    const alice = await member('alice')
    expect(await me(alice.cookie)).toMatchObject({ role: null, branchId: null, teacherId: null, branches: [] })
  })

  it('resolves a branch admin and a teacher from the plugin tables on every call', async () => {
    const { member } = await world()
    const branch = await insertBranch('AAA', 'Cabang A')
    const other = await insertBranch('BBB', 'Cabang B')
    const staff = await member('staff')
    const teacher = await member('guru')
    await withSql((sql) => {
      sql.exec('INSERT INTO bimbel_staff (user_id, branch_id) VALUES (?, ?)', staff.id, branch)
      const id = sql.exec<{ id: number }>("INSERT INTO bimbel_teachers (user_id, name) VALUES (?, 'Bu Guru') RETURNING id", teacher.id).one().id
      sql.exec('INSERT INTO bimbel_teacher_branches (teacher_id, branch_id) VALUES (?, ?), (?, ?)', id, branch, id, other)
    })
    expect(await me(staff.cookie)).toMatchObject({ role: 'cabang', branchId: branch, branches: [{ id: branch, code: 'AAA' }] })
    const guru = await me(teacher.cookie)
    expect(guru.role).toBe('guru')
    expect(guru.branches.map(item => item.code)).toEqual(['AAA', 'BBB'])
    // Removing the link takes the role away at once: nothing is cached.
    await withSql(sql => sql.exec('DELETE FROM bimbel_staff'))
    expect((await me(staff.cookie)).role).toBeNull()
  })

  it('ignores an inactive teacher', async () => {
    const { member } = await world()
    const teacher = await member('guru')
    await withSql(sql => sql.exec("INSERT INTO bimbel_teachers (user_id, name, active) VALUES (?, 'Bu Guru', 0)", teacher.id))
    expect((await me(teacher.cookie)).role).toBeNull()
    expect(db()).toBeTruthy()
    expect(env).toBeTruthy()
  })
})
