import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { api, json, newBranch, newStaff, withSql } from './test-support'
import type { AuditRow, BranchSummary, StaffMember } from './contract'
import type { ListPage } from '@/features/list/contract'

describe('branches', () => {
  it('lets only the central admin create and edit them, with a unique code', async () => {
    const a = await api()
    const created = await a.post('/api/bimbel/branches', { code: 'sby', name: 'Surabaya', address: 'Jl. Raya 1' })
    expect(created.status).toBe(201)
    expect(await json<BranchSummary>(created)).toMatchObject({ code: 'SBY', name: 'Surabaya', active: true, staff: 0, codeLocked: false })
    expect((await a.post('/api/bimbel/branches', { code: 'SBY', name: 'Dobel' })).status).toBe(409)
    expect((await a.post('/api/bimbel/branches', { code: 'a', name: 'Pendek' })).status).toBe(400)
    expect((await a.post('/api/bimbel/branches', { code: 'OK', name: '' })).status).toBe(400)
    const list = await json<{ items: BranchSummary[] }>(await a.get('/api/bimbel/branches'))
    expect(list.items.map(branch => branch.code)).toEqual(['SBY'])

    const staff = await newStaff(a, 'admin-sby', list.items[0]!.id)
    expect((await a.get('/api/bimbel/branches', staff)).status).toBe(403)
    expect((await a.post('/api/bimbel/branches', { code: 'XX', name: 'Baru' }, staff)).status).toBe(403)
    expect((await a.put(`/api/bimbel/branches/${list.items[0]!.id}`, { code: 'SBY', name: 'Ubah' }, staff)).status).toBe(403)
  })

  it('keeps a code that a receipt uses, deactivates and reactivates, and audits each change', async () => {
    const a = await api()
    const id = await newBranch(a, 'MLG', 'Malang')
    expect((await a.put(`/api/bimbel/branches/${id}`, { code: 'MLN', name: 'Malang' })).status).toBe(200)
    expect((await json<BranchSummary>(await a.put(`/api/bimbel/branches/${id}`, { code: 'MLN', name: 'Malang Kota', active: false }))).active).toBe(false)
    await withSql((sql) => {
      const student = sql.exec<{ id: number }>("INSERT INTO bimbel_students (branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on) VALUES (?, 'Siswa', '2015-01-01', 'Ortu', '628123456789', 3, '2026-01-01') RETURNING id", id).one().id
      const bill = sql.exec<{ id: number }>('INSERT INTO bimbel_bills (branch_id, student_id, year, month, amount) VALUES (?, ?, 2026, 11, 100000) RETURNING id', id, student).one().id
      sql.exec("INSERT INTO bimbel_receipts (bill_id, branch_id, number, token, paid_on, method, amount) VALUES (?, ?, 'KW/MLN/2026/11/0001', ?, '2026-11-02', 'tunai', 1000)", bill, id, 'x'.repeat(22))
    })
    const locked = await a.put(`/api/bimbel/branches/${id}`, { code: 'ZZZ', name: 'Malang Kota' })
    expect(locked.status).toBe(409)
    expect((await a.put(`/api/bimbel/branches/${id}`, { code: 'MLN', name: 'Malang Kota', active: true })).status).toBe(200)
    expect((await a.put('/api/bimbel/branches/9999', { code: 'AB', name: 'Tidak ada' })).status).toBe(404)
    expect((await a.put('/api/bimbel/branches/abc', { code: 'AB', name: 'Rusak' })).status).toBe(400)
    const log = await json<ListPage<AuditRow>>(await a.get('/api/bimbel/audit'))
    expect(log.items.map(row => row.action)).toEqual(['Cabang diaktifkan', 'Cabang dinonaktifkan', 'Cabang diubah', 'Cabang dibuat'])
    expect(log.items.every(row => row.username === 'owner')).toBe(true)
  })
})

describe('branch admin accounts', () => {
  it('creates an account bound to a branch that must change its password, and moves it', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const created = await a.post('/api/bimbel/staff', { username: 'Staff-A', password: 'Initial-password-123!', branchId: one })
    expect(created.status).toBe(201)
    const staff = await json<StaffMember>(created)
    expect(staff).toMatchObject({ username: 'staff-a', branchId: one, active: true })
    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'staff-a', password: 'Initial-password-123!' } })
    expect((await json<{ user: { must_change_password: boolean; role: string } }>(login)).user).toMatchObject({ must_change_password: true, role: 'member' })

    expect((await a.post('/api/bimbel/staff', { username: 'staff-a', password: 'Initial-password-123!', branchId: one })).status).toBe(409)
    expect((await a.post('/api/bimbel/staff', { username: 'x', password: 'Initial-password-123!', branchId: one })).status).toBe(400)
    expect((await a.post('/api/bimbel/staff', { username: 'ok-user', password: 'short', branchId: one })).status).toBe(400)
    expect((await a.post('/api/bimbel/staff', { username: 'ok-user', password: 'Initial-password-123!', branchId: 999 })).status).toBe(404)

    expect((await json<StaffMember>(await a.patch(`/api/bimbel/staff/${staff.userId}`, { branchId: two }))).branchName).toBe('Cabang BBB')
    const rows = await json<{ items: StaffMember[] }>(await a.get(`/api/bimbel/staff?cabang=${two}`))
    expect(rows.items.map(row => row.username)).toEqual(['staff-a'])
    expect((await json<{ items: StaffMember[] }>(await a.get(`/api/bimbel/staff?cabang=${one}`))).items).toEqual([])
  })

  it('refuses new admins and moves into a deactivated branch', async () => {
    const a = await api()
    const id = await newBranch(a, 'OFF')
    const live = await newBranch(a, 'ON')
    await a.put(`/api/bimbel/branches/${id}`, { code: 'OFF', name: 'Tutup', active: false })
    expect((await a.post('/api/bimbel/staff', { username: 'late-admin', password: 'Initial-password-123!', branchId: id })).status).toBe(409)
    const staff = await json<StaffMember>(await a.post('/api/bimbel/staff', { username: 'early-admin', password: 'Initial-password-123!', branchId: live }))
    expect((await a.patch(`/api/bimbel/staff/${staff.userId}`, { branchId: id })).status).toBe(409)
  })

  it('lets a branch admin read only their own branch’s admins; another branch answers 404', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    await newStaff(a, 'admin-b', two)
    expect((await json<{ items: StaffMember[] }>(await a.get('/api/bimbel/staff', cookie))).items.map(row => row.username)).toEqual(['admin-a'])
    expect((await a.get(`/api/bimbel/staff?cabang=${two}`, cookie)).status).toBe(404)
    expect((await json<{ items: StaffMember[] }>(await a.get(`/api/bimbel/staff?cabang=${one}`, cookie))).items).toHaveLength(1)
    expect((await a.post('/api/bimbel/staff', { username: 'new-one', password: 'Initial-password-123!', branchId: one }, cookie)).status).toBe(403)
    const mate = (await json<{ items: StaffMember[] }>(await a.get(`/api/bimbel/staff?cabang=${two}`))).items[0]!
    expect((await a.patch(`/api/bimbel/staff/${mate.userId}`, { branchId: one }, cookie)).status).toBe(403)
  })
})

describe('audit log', () => {
  it('is read by the central admin only, with filters', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    expect((await a.get('/api/bimbel/audit', cookie)).status).toBe(403)
    expect((await a.get('/api/bimbel/audit/actions', cookie)).status).toBe(403)
    const byBranch = await json<ListPage<AuditRow>>(await a.get(`/api/bimbel/audit?cabang=${two}`))
    expect(byBranch.items.map(row => row.action)).toEqual(['Cabang dibuat'])
    const byAction = await json<ListPage<AuditRow>>(await a.get('/api/bimbel/audit?action=' + encodeURIComponent('Admin cabang dibuat')))
    expect(byAction.items).toMatchObject([{ username: 'owner', branchId: one, detail: { username: 'admin-a' } }])
    expect((await json<{ actions: string[] }>(await a.get('/api/bimbel/audit/actions'))).actions).toEqual(['Admin cabang dibuat', 'Cabang dibuat'])
    expect((await json<ListPage<AuditRow>>(await a.get('/api/bimbel/audit?from=2999-01-01'))).total).toBe(0)
    expect((await json<ListPage<AuditRow>>(await a.get('/api/bimbel/audit?user=OWNER'))).total).toBeGreaterThan(0)
  })
})
