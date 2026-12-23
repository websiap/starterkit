import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { CashEntry, CashReport, ReceiptSummary } from './contract'
import { api, currentMonth, insertTariff, json, newBranch, newStaff, newStudent, newTeacher, pay, teacherSession, withSql } from './test-support'

type A = Awaited<ReturnType<typeof api>>
const entry = (over: Record<string, unknown> = {}) => ({ date: '2026-11-10', type: 'keluar', category: 'Listrik', amount: 150000, note: 'Token', ...over })
const add = (a: A, branch: number | null, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/cash${branch ? `?cabang=${branch}` : ''}`, body, cookie)
const list = async (a: A, query: string, cookie = a.admin) => json<ListPage<CashEntry>>(await a.get(`/api/bimbel/cash${query}`, cookie))

describe('manual entries (TC-12)', () => {
  it('records an entry and refuses 0, negative amounts and bad fields', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const ok = await add(a, branch, entry())
    expect(ok.status).toBe(201)
    expect(await json<CashEntry>(ok)).toMatchObject({ type: 'keluar', category: 'Listrik', amount: 150000, source: 'manual', voided: false, recordedBy: 'owner', editable: true })
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { category: '' }, { type: 'transfer' }, { date: '2026-02-30' }]) {
      const response = await add(a, branch, entry(bad))
      expect(response.status, JSON.stringify(bad)).toBe(400)
    }
    expect((await list(a, `?cabang=${branch}&bulan=2026-11`)).total).toBe(1)
    expect((await add(a, null, entry())).status).toBe(400)
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'AAA', name: 'A', active: false })
    expect((await add(a, branch, entry())).status).toBe(409)
  })

  it('lets a branch admin edit and void entries of the current month only, the central admin at any time', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const cookie = await newStaff(a, 'admin-a', branch)
    const { today } = await currentMonth(a)
    const now = await json<CashEntry>(await add(a, null, entry({ date: today }), cookie))
    const old = await json<CashEntry>(await add(a, branch, entry({ date: '2025-01-15', category: 'Lama' })))
    expect(old.editable).toBe(true)
    const asStaff = await list(a, '?bulan=2025-01', cookie)
    expect(asStaff.items[0]).toMatchObject({ category: 'Lama', editable: false })
    expect((await a.put(`/api/bimbel/cash/${old.id}`, entry({ date: '2025-01-15', amount: 5 }), cookie)).status).toBe(403)
    expect((await a.del(`/api/bimbel/cash/${old.id}`, cookie)).status).toBe(403)
    expect((await a.put(`/api/bimbel/cash/${now.id}`, entry({ date: '2025-01-15' }), cookie)).status).toBe(403)
    expect((await json<CashEntry>(await a.put(`/api/bimbel/cash/${now.id}`, entry({ date: today, amount: 99000, category: 'Air' }), cookie))).amount).toBe(99000)
    expect((await a.put(`/api/bimbel/cash/${old.id}`, entry({ date: '2025-01-15', amount: 7 }))).status).toBe(200)
    expect((await a.del(`/api/bimbel/cash/${now.id}`, cookie)).status).toBe(200)
    expect((await a.del(`/api/bimbel/cash/${now.id}`, cookie)).status).toBe(409)
    expect((await a.put(`/api/bimbel/cash/${now.id}`, entry({ date: today }), cookie)).status).toBe(409)
    expect((await a.del(`/api/bimbel/cash/${old.id}`)).status).toBe(200)
    const actions = await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action LIKE 'Kas%' ORDER BY id").toArray().map(row => row.action))
    expect(actions).toEqual(['Kas dicatat', 'Kas dicatat', 'Kas diubah', 'Kas diubah', 'Kas dibatalkan', 'Kas dibatalkan'])
  })

  it('does not let automatic entries be edited or voided directly', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await insertTariff('SD', 1, 6, 100000)
    const student = await newStudent(a, branch, { fee: 100000 })
    const { today } = await currentMonth(a)
    const month = today.slice(0, 7)
    const [registration] = (await list(a, `?bulan=${month}`)).items
    expect(registration).toMatchObject({ source: 'pendaftaran', category: 'Pendaftaran', editable: false })
    const billId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_bills').one().id)
    await pay(a, student.id, [{ billId, amount: 100000 }])
    const spp = (await list(a, `?bulan=${month}&tipe=masuk`)).items.find(item => item.source === 'pembayaran')!
    for (const id of [registration!.id, spp.id]) {
      expect((await a.put(`/api/bimbel/cash/${id}`, entry({ date: today, type: 'masuk' }))).status).toBe(409)
      expect((await a.del(`/api/bimbel/cash/${id}`)).status).toBe(409)
    }
  })
})

describe('listing and isolation', () => {
  it('filters by month, type and search, and keeps a branch admin inside their branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    await add(a, one, entry({ date: '2026-10-05', category: 'Sewa' }))
    await add(a, one, entry({ date: '2026-11-05', category: 'Listrik' }))
    await add(a, one, entry({ date: '2026-11-06', type: 'masuk', category: 'Donasi', note: 'Hibah', amount: 500000 }))
    await add(a, two, entry({ date: '2026-11-07', category: 'Rahasia B' }))
    expect((await list(a, '?bulan=2026-11')).total).toBe(3)
    expect((await list(a, `?bulan=2026-11&cabang=${one}`)).total).toBe(2)
    expect((await list(a, '?bulan=2026-11', cookie)).items.map(item => item.category).sort()).toEqual(['Donasi', 'Listrik'])
    expect((await list(a, '?bulan=2026-11&tipe=masuk')).items.map(item => item.category)).toEqual(['Donasi'])
    expect((await list(a, '?bulan=2026-11&q=hibah')).total).toBe(1)
    expect((await list(a, '?bulan=2026-10')).total).toBe(1)
    expect((await list(a, '?bulan=2026-11&sort=amount&cabang=' + one)).items.map(item => item.amount)).toEqual([150000, 500000])
    expect((await a.get(`/api/bimbel/cash?cabang=${two}`, cookie)).status).toBe(404)
    const theirs = (await list(a, `?bulan=2026-11&cabang=${two}`)).items[0]!
    expect((await a.put(`/api/bimbel/cash/${theirs.id}`, entry(), cookie)).status).toBe(404)
    expect((await a.del(`/api/bimbel/cash/${theirs.id}`, cookie)).status).toBe(404)
    expect((await json<{ items: string[] }>(await a.get(`/api/bimbel/cash/categories?cabang=${one}`))).items.sort()).toEqual(['Donasi', 'Listrik', 'Sewa'])
    expect((await json<{ items: string[] }>(await a.get('/api/bimbel/cash/categories', cookie))).items).not.toContain('Rahasia B')
  })
})

describe('the monthly report (TC-13)', () => {
  it('totals equal the sum of the listed non-voided entries, per category, per branch and combined', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    await add(a, one, entry({ type: 'masuk', category: 'Donasi', amount: 1000000 }))
    await add(a, one, entry({ category: 'Listrik', amount: 200000 }))
    await add(a, one, entry({ category: 'Listrik', amount: 100000 }))
    const gone = await json<CashEntry>(await add(a, one, entry({ category: 'Salah', amount: 999999 })))
    await add(a, two, entry({ type: 'masuk', category: 'Donasi', amount: 400000 }))
    await add(a, two, entry({ category: 'Sewa', amount: 150000 }))
    await add(a, one, entry({ date: '2026-10-31', category: 'Bulan lain', amount: 77777 }))
    await a.del(`/api/bimbel/cash/${gone.id}`)

    const first = await json<CashReport>(await a.get(`/api/bimbel/cash/report?bulan=2026-11&cabang=${one}`))
    expect(first).toMatchObject({ income: 1000000, expense: 300000, net: 700000, year: 2026, month: 11, branchId: one })
    expect(first.categories).toEqual([{ type: 'masuk', category: 'Donasi', total: 1000000, count: 1 }, { type: 'keluar', category: 'Listrik', total: 300000, count: 2 }])
    const listed = (await list(a, `?bulan=2026-11&cabang=${one}&size=100`)).items.filter(item => !item.voided)
    expect(listed.filter(item => item.type === 'masuk').reduce((sum, item) => sum + item.amount, 0)).toBe(first.income)
    expect(listed.filter(item => item.type === 'keluar').reduce((sum, item) => sum + item.amount, 0)).toBe(first.expense)

    const all = await json<CashReport>(await a.get('/api/bimbel/cash/report?bulan=2026-11'))
    expect(all).toMatchObject({ income: 1400000, expense: 450000, net: 950000, branchId: null })
    expect(all.branches.map(item => [item.name, item.income, item.expense, item.net])).toEqual([['Cabang AAA', 1000000, 300000, 700000], ['Cabang BBB', 400000, 150000, 250000]])
    const cookie = await newStaff(a, 'admin-b', two)
    const mine = await json<CashReport>(await a.get('/api/bimbel/cash/report?bulan=2026-11', cookie))
    expect(mine).toMatchObject({ income: 400000, expense: 150000, branchId: two, branches: [] })
    expect((await a.get(`/api/bimbel/cash/report?cabang=${one}`, cookie)).status).toBe(404)
  })

  it('counts tuition and registration automatically and drops a voided receipt from the totals', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await insertTariff('SD', 1, 6, 250000)
    const student = await newStudent(a, branch, { fee: 100000, discount: 25000 })
    const billId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_bills').one().id)
    const receipt = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, student.id, [{ billId, amount: 250000 }]))).receipts[0]!
    const month = (await currentMonth(a)).today.slice(0, 7)
    expect(await json<CashReport>(await a.get(`/api/bimbel/cash/report?bulan=${month}&cabang=${branch}`))).toMatchObject({ income: 325000, expense: 0, net: 325000 })
    await a.post(`/api/bimbel/receipts/${receipt.id}/void`, { reason: 'Salah' })
    const after = await json<CashReport>(await a.get(`/api/bimbel/cash/report?bulan=${month}&cabang=${branch}`))
    expect(after).toMatchObject({ income: 75000, net: 75000 })
    expect(after.categories).toEqual([{ type: 'masuk', category: 'Pendaftaran', total: 75000, count: 1 }])
    const entries = (await list(a, `?bulan=${month}&cabang=${branch}`)).items
    expect(entries.find(item => item.source === 'pembayaran')).toMatchObject({ voided: true })
  })
})

describe('the CSV export', () => {
  it('lists the month with totals, quotes cells and defuses formulas', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await add(a, branch, entry({ category: '=HYPERLINK("x")', note: 'dua, koma\nbaris', amount: 100 }))
    await add(a, branch, entry({ type: 'masuk', category: 'Donasi', amount: 300, note: '' }))
    const response = await a.get(`/api/bimbel/cash/export?bulan=2026-11&cabang=${branch}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/csv')
    expect(response.headers.get('content-disposition')).toContain('kas-AAA-2026-11.csv')
    const csv = await response.text()
    expect(csv.startsWith('﻿Tanggal,Cabang,Jenis,Kategori,Nominal,Catatan,Sumber,Status')).toBe(true)
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('"dua, koma\nbaris"')
    expect(csv).toContain(',Total masuk,300')
    expect(csv).toContain(',Selisih,200')
    expect((await a.get('/api/bimbel/cash/export?cabang=999')).status).toBe(404)
  })
})

describe('a teacher gets 403 on every cash route (TC-15)', () => {
  it('refuses reading, writing and reports', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    const cookie = await teacherSession(a, teacher.id, 'bu-sari')
    const made = await json<CashEntry>(await add(a, branch, entry()))
    const responses = await Promise.all([
      a.get('/api/bimbel/cash', cookie), add(a, null, entry(), cookie), a.put(`/api/bimbel/cash/${made.id}`, entry(), cookie), a.del(`/api/bimbel/cash/${made.id}`, cookie),
      a.get('/api/bimbel/cash/report', cookie), a.get('/api/bimbel/cash/export', cookie), a.get('/api/bimbel/cash/categories', cookie),
    ])
    expect(responses.map(response => response.status)).toEqual(Array(7).fill(403))
  })
})
