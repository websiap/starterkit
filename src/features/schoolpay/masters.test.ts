import { describe, expect, it } from 'vitest'
import { gradeFromName, type AcademicYear, type AuditRow, type CashierList, type Me, type PaymentMethod, type SchoolClass } from './contract'
import type { ListPage } from '@/features/list/contract'
import { call } from '../../../tests/helpers'
import { world } from './test-support'

describe('academic years', () => {
  it('makes the first year active, switches the active year, and audits the switch', async () => {
    const w = await world()
    const first = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })).json<AcademicYear>()
    expect(first).toMatchObject({ name: '2026/2027', active: true })
    const next = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2027 })).json<AcademicYear>()
    expect(next.active).toBe(false)
    expect((await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })).status).toBe(409)
    expect((await w.send('POST', '/api/schoolpay/years', { startYear: 1999 })).status).toBe(400)

    expect((await w.send('POST', `/api/schoolpay/years/${next.id}/activate`)).status).toBe(200)
    const years = await (await w.get('/api/schoolpay/years')).json<{ items: AcademicYear[] }>()
    expect(years.items.map(y => [y.name, y.active])).toEqual([['2027/2028', true], ['2026/2027', false]])
    const audit = await (await w.get('/api/schoolpay/audit')).json<ListPage<AuditRow>>()
    expect(audit.items).toMatchObject([{ action: 'Tahun ajaran aktif diganti', username: 'owner', detail: { tahun: '2027/2028' } }])
  })

  it('deletes only a year without classes, and the active one only when it is the last', async () => {
    const w = await world()
    const a = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })).json<AcademicYear>()
    const b = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2027 })).json<AcademicYear>()
    await w.send('POST', `/api/schoolpay/classes?tahun=${b.id}`, { name: '7A', grade: 7 })
    expect((await w.send('DELETE', `/api/schoolpay/years/${b.id}`)).status).toBe(409)
    expect((await w.send('DELETE', `/api/schoolpay/years/${a.id}`)).status).toBe(409)
    const c = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2028 })).json<AcademicYear>()
    expect((await w.send('DELETE', `/api/schoolpay/years/${c.id}`)).status).toBe(200)
    expect((await w.send('DELETE', `/api/schoolpay/years/${c.id}`)).status).toBe(404)
  })
})

describe('classes', () => {
  it('creates several classes at once, or none when a row is refused', async () => {
    const w = await world()
    const year = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })).json<AcademicYear>()
    await w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7A', grade: 7 })
    const batch = (classes: unknown) => w.send('POST', `/api/schoolpay/classes/batch?tahun=${year.id}`, { classes })
    const names = async () => (await (await w.get(`/api/schoolpay/classes?tahun=${year.id}`)).json<{ items: SchoolClass[] }>()).items.map(c => c.name)

    expect(await (await batch([{ name: '7B', grade: 7 }, { name: '7a', grade: 7 }])).json()).toMatchObject({ error: 'Baris 2: kelas 7a sudah ada di tahun ajaran ini.' })
    expect(await (await batch([{ name: '8A', grade: 8 }, { name: '8a', grade: 8 }])).json()).toMatchObject({ error: 'Baris 2: kelas 8a tertulis dua kali.' })
    expect((await batch([{ name: '8A', grade: 8 }, { name: '9A', grade: 13 }])).status).toBe(400)
    expect((await batch([])).status).toBe(400)
    expect(await names()).toEqual(['7A'])

    const created = await batch([{ name: '7B', grade: 7 }, { name: 'X IPA 1', grade: '10' }])
    expect(created.status).toBe(201)
    expect((await created.json<{ items: SchoolClass[] }>()).items.map(c => [c.name, c.grade, c.yearId])).toEqual([['7B', 7, year.id], ['X IPA 1', 10, year.id]])
    expect(await names()).toEqual(['7A', '7B', 'X IPA 1'])
  })

  it('guesses a grade from the start of a class name', () => {
    expect(['7A', '12 IPA', 'X IPA 1', 'XII-2', 'VIIA', 'XA', 'Ibnu Sina', 'Kelas 7', '13A', ''].map(gradeFromName))
      .toEqual([7, 12, 10, 12, 7, 10, null, null, null, null])
  })

  it('lists the active year by default, refuses a duplicate name, and deletes an empty class', async () => {
    const w = await world()
    expect(await (await w.get('/api/schoolpay/classes')).json()).toEqual({ yearId: null, items: [] })
    const year = await (await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })).json<AcademicYear>()
    expect((await w.send('POST', '/api/schoolpay/classes', { name: '7A', grade: 7 })).status).toBe(400)
    const b = await (await w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '8A', grade: 8 })).json<SchoolClass>()
    await w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7A', grade: '7' })
    const duplicate = await w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: '7a', grade: 7 })
    expect(duplicate.status).toBe(400)
    expect(await duplicate.json()).toMatchObject({ errors: { name: 'Nama kelas sudah dipakai.' } })
    expect((await w.send('POST', `/api/schoolpay/classes?tahun=${year.id}`, { name: 'X', grade: 13 })).status).toBe(400)

    const list = await (await w.get('/api/schoolpay/classes')).json<{ yearId: number; items: SchoolClass[] }>()
    expect(list.yearId).toBe(year.id)
    expect(list.items.map(c => c.name)).toEqual(['7A', '8A'])
    expect(await (await w.send('PUT', `/api/schoolpay/classes/${b.id}`, { name: '8B', grade: 8 })).json()).toMatchObject({ name: '8B' })
    expect((await w.send('DELETE', `/api/schoolpay/classes/${b.id}`)).status).toBe(200)
    expect((await w.get('/api/schoolpay/classes?tahun=999')).status).toBe(404)
  })
})

describe('payment methods', () => {
  it('creates cash and transfer methods and keeps the system methods active', async () => {
    const w = await world()
    const bsi = await (await w.send('POST', '/api/schoolpay/methods', { name: 'Transfer BSI', kind: 'transfer', sort: 10 })).json<PaymentMethod>()
    expect(bsi).toMatchObject({ kind: 'transfer', active: true, system: false })
    expect((await w.send('POST', '/api/schoolpay/methods', { name: 'Lain', kind: 'savings' })).status).toBe(400)
    expect((await w.send('POST', '/api/schoolpay/methods', { name: 'tunai', kind: 'cash' })).status).toBe(400)
    expect(await (await w.send('PUT', `/api/schoolpay/methods/${bsi.id}`, { name: 'BSI', active: false, sort: 10 })).json()).toMatchObject({ name: 'BSI', active: false })

    const methods = await (await w.get('/api/schoolpay/methods')).json<{ items: PaymentMethod[] }>()
    expect(methods.items.map(m => m.name)).toEqual(['Tunai', 'BSI', 'Tabungan', 'Pemindahan'])
    const savings = methods.items.find(m => m.kind === 'savings')!
    expect(savings.system).toBe(true)
    expect((await w.send('PUT', `/api/schoolpay/methods/${savings.id}`, { name: 'Tabungan', active: false, sort: 90 })).status).toBe(409)
    const audit = await (await w.get('/api/schoolpay/audit/actions')).json<{ actions: string[] }>()
    expect(audit.actions).toEqual(['Metode pembayaran dibuat', 'Metode pembayaran diubah'])
  })
})

describe('cashier accounts', () => {
  it('creates a cashier account, promotes an existing member, and takes the role away', async () => {
    const w = await world()
    const created = await w.send('POST', '/api/schoolpay/cashiers', { username: 'kasir1', password: 'Password123!@#' })
    expect(created.status).toBe(201)
    expect((await w.send('POST', '/api/schoolpay/cashiers', { username: 'kasir1', password: 'Password123!@#' })).status).toBe(409)
    expect((await w.send('POST', '/api/schoolpay/cashiers', { username: 'kasir2', password: 'short' })).status).toBe(400)

    const tamu = await w.member('tamu')
    let list = await (await w.get('/api/schoolpay/cashiers')).json<CashierList>()
    expect(list.items.map(c => c.username)).toEqual(['kasir1'])
    expect(list.candidates).toEqual([{ userId: tamu.id, username: 'tamu' }])
    expect((await w.send('POST', '/api/schoolpay/cashiers', { userId: tamu.id })).status).toBe(201)
    expect((await w.send('POST', '/api/schoolpay/cashiers', { userId: tamu.id })).status).toBe(409)
    expect(await (await w.get('/api/schoolpay/me', tamu.cookie)).json<Me>()).toMatchObject({ role: 'kasir', username: 'tamu', school: { schoolName: 'Nama Sekolah' } })

    expect((await w.send('DELETE', `/api/schoolpay/cashiers/${tamu.id}`)).status).toBe(200)
    expect(await (await w.get('/api/schoolpay/me', tamu.cookie)).json<Me>()).toMatchObject({ role: null })
    list = await (await w.get('/api/schoolpay/cashiers')).json<CashierList>()
    expect(list.candidates.map(c => c.username)).toEqual(['tamu'])
    const audit = await (await w.get('/api/schoolpay/audit?action=Kasir%20dilepas')).json<ListPage<AuditRow>>()
    expect(audit.items).toMatchObject([{ detail: { username: 'tamu' } }])
  })
})

describe('access to masters', () => {
  it('lets a kasir read years, classes and methods but write nothing, and refuses an unlinked member', async () => {
    const w = await world()
    await w.send('POST', '/api/schoolpay/years', { startYear: 2026 })
    const kasir = (await w.member('rina', true)).cookie
    const tamu = (await w.member('tamu')).cookie
    for (const path of ['/api/schoolpay/years', '/api/schoolpay/classes', '/api/schoolpay/methods']) {
      expect((await w.get(path, kasir)).status).toBe(200)
      expect((await w.get(path, tamu)).status).toBe(403)
    }
    for (const path of ['/api/schoolpay/cashiers', '/api/schoolpay/audit', '/api/schoolpay/audit/actions']) expect((await w.get(path, kasir)).status).toBe(403)
    expect((await w.send('POST', '/api/schoolpay/years', { startYear: 2027 }, kasir)).status).toBe(403)
    expect((await w.send('POST', '/api/schoolpay/classes', { name: '7A', grade: 7 }, kasir)).status).toBe(403)
    expect((await w.send('POST', '/api/schoolpay/methods', { name: 'BSI', kind: 'transfer' }, kasir)).status).toBe(403)
    expect((await w.send('POST', '/api/schoolpay/cashiers', { username: 'x12', password: 'Password123!@#' }, kasir)).status).toBe(403)
    expect((await call('/api/schoolpay/years')).status).toBe(401)
  })
})
