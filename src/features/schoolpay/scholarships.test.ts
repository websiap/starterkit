import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AuditRow, PaymentMethod, PaymentType, Scholarship, ScholarshipCategory, ScholarshipCopyPreview, ScholarshipPreview, ScholarshipRecapRow, StudentInvoices } from './contract'
import { runInDurableObject } from 'cloudflare:test'
import { applyMigrations } from '@/server/migrations'
import { migrations } from './migrations'
import { db, school } from './test-support'

/** SPP 300k/month (generated for Rina and Budi), Uang Gedung (once), a category "Yatim", and helpers. */
async function setup() {
  const s = await school()
  const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000 }))
  const gedung = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'Uang Gedung', kind: 'once', amount: 1000000 }))
  const rina = await s.add('1001', 'Rina')
  const budi = await s.add('1002', 'Budi')
  await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
  const yatim = await s.json<ScholarshipCategory>(s.send('POST', '/api/schoolpay/scholarship-categories', { name: 'Yatim' }))
  const tariffs = async (studentId: number) => {
    const { invoices } = await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${studentId}/invoices`))
    return Object.fromEntries(invoices.find(i => i.typeName === 'SPP')!.lines.map(line => [line.month!, [line.tariff, line.paid]])) as Record<number, [number, number]>
  }
  const base = { studentId: rina.id, typeId: spp.id, categoryId: yatim.id, startMonth: 7, endMonth: 12, reducedTariff: 100000, basis: 'SK 12/2026' }
  return { ...s, spp, gedung, rina, budi, yatim, tariffs, base }
}

describe('scholarships', () => {
  it('sets the tariff of the months in range in the same write, and back to the base tariff when removed', async () => {
    const c = await setup()
    const response = await c.send('POST', '/api/schoolpay/scholarships', c.base)
    expect(response.status).toBe(201)
    const created = await response.json<Scholarship>()
    expect(created).toMatchObject({ studentName: 'Rina', className: '7A', typeName: 'SPP', categoryName: 'Yatim', period: 'Juli 2026 – Desember 2026', reducedTariff: 100000 })
    expect(await c.json<Scholarship>(c.send('GET', `/api/schoolpay/scholarships/${created.id}`))).toEqual(created)
    expect((await c.send('GET', '/api/schoolpay/scholarships/999')).status).toBe(404)
    let t = await c.tariffs(c.rina.id)
    expect([t[7]![0], t[12]![0], t[1]![0], t[6]![0]]).toEqual([100000, 100000, 300000, 300000])
    expect((await c.tariffs(c.budi.id))[7]![0]).toBe(300000)

    // Moving the range: the months it leaves go back, the ones it enters are reduced.
    await c.send('PUT', `/api/schoolpay/scholarships/${created.id}`, { ...c.base, startMonth: 10, endMonth: 3, reducedTariff: 0 })
    t = await c.tariffs(c.rina.id)
    expect([t[7]![0], t[9]![0], t[10]![0], t[3]![0], t[4]![0]]).toEqual([300000, 300000, 0, 0, 300000])

    expect((await c.send('DELETE', `/api/schoolpay/scholarships/${created.id}`)).status).toBe(200)
    expect(Object.values(await c.tariffs(c.rina.id)).every(([tariff]) => tariff === 300000)).toBe(true)
    const audit = await c.json<ListPage<AuditRow>>(c.send('GET', '/api/schoolpay/audit'))
    expect(audit.items.map(row => row.action).filter(action => action.startsWith('Beasiswa'))).toEqual(['Beasiswa dihapus', 'Beasiswa diubah', 'Beasiswa dibuat'])
  })

  it('refuses overlapping months, a monthly type without months, an inactive category and an end before the start', async () => {
    const c = await setup()
    await c.send('POST', '/api/schoolpay/scholarships', c.base)
    const overlap = await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, startMonth: 12, endMonth: 2 })
    expect(overlap.status).toBe(409)
    expect((await overlap.json<{ error: string }>()).error).toContain('bertumpang tindih')
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, startMonth: 1, endMonth: 6, reducedTariff: 150000 })).status).toBe(201)
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, studentId: c.budi.id, startMonth: null, endMonth: null })).status).toBe(400)
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, studentId: c.budi.id, startMonth: 7, endMonth: null })).status).toBe(400)
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, studentId: c.budi.id, startMonth: 3, endMonth: 9 })).status).toBe(400)
    await c.send('PUT', `/api/schoolpay/scholarship-categories/${c.yatim.id}`, { name: 'Yatim', active: false, sort: 0 })
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, studentId: c.budi.id })).status).toBe(400)
    expect((await c.send('DELETE', `/api/schoolpay/scholarship-categories/${c.yatim.id}`)).status).toBe(409)
  })

  it('previews the overpaid months before saving, and a paid month above the new tariff becomes overpaid', async () => {
    const c = await setup()
    const lines = (await c.json<StudentInvoices>(c.send('GET', `/api/schoolpay/students/${c.rina.id}/invoices`))).invoices[0]!.lines
    const cash = (await c.json<{ items: PaymentMethod[] }>(c.send('GET', '/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!.id
    await c.send('POST', '/api/schoolpay/payments', { studentId: c.rina.id, methodId: cash, lines: [7, 8].map(month => ({ lineId: lines.find(l => l.month === month)!.id, amount: 300000 })) })
    const preview = await c.json<ScholarshipPreview>(c.send('POST', '/api/schoolpay/scholarships/preview', c.base))
    expect(preview.lines.length).toBe(6)
    expect(preview.lines[0]).toEqual({ label: 'Juli 2026', from: 300000, to: 100000, paid: 300000, overpaid: 200000 })
    expect(preview.overpaid).toBe(400000)
    await c.send('POST', '/api/schoolpay/scholarships', c.base)
    const t = await c.tariffs(c.rina.id)
    expect(t[7]).toEqual([100000, 300000])
    const { invoices } = await c.json<StudentInvoices>(c.send('GET', `/api/schoolpay/students/${c.rina.id}/invoices`))
    expect(invoices[0]!.lines.find(l => l.month === 7)!.state).toBe('lebih')
  })

  it('applies to invoices generated later and to bulk tariff changes, and the recap counts the reduction', async () => {
    const c = await setup()
    const sid = await c.add('1003', 'Sari')
    await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, studentId: sid.id, startMonth: 7, endMonth: 6, reducedTariff: 50000 })
    await c.send('POST', '/api/schoolpay/invoices/generate', { typeId: c.spp.id })
    expect(Object.values(await c.tariffs(sid.id)).every(([tariff]) => tariff === 50000)).toBe(true)
    await c.send('POST', '/api/schoolpay/scholarships', c.base)
    const recap = await c.json<{ items: ScholarshipRecapRow[] }>(c.send('GET', `/api/schoolpay/scholarships/recap?tahun=${c.year.id}`))
    expect(recap.items).toEqual([{ categoryId: c.yatim.id, categoryName: 'Yatim', scholarships: 2, students: 2, reduction: 12 * 250000 + 6 * 200000 }])
    const list = await c.json<ListPage<Scholarship>>(c.send('GET', '/api/schoolpay/scholarships?q=sari'))
    expect(list.items.map(item => item.studentName)).toEqual(['Sari'])
  })

  it('covers the single line of a one-time type: one per student, months ignored, and the type keeps its kind', async () => {
    const c = await setup()
    const gedung = async (studentId: number) => (await c.json<StudentInvoices>(c.send('GET', `/api/schoolpay/students/${studentId}/invoices`))).invoices.find(i => i.typeName === 'Uang Gedung')?.lines[0]
    const once = { ...c.base, typeId: c.gedung.id, startMonth: null, endMonth: null, reducedTariff: 500000 }
    // Before the invoice exists: the tariff is used when it is made.
    const sari = await c.add('1003', 'Sari')
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...once, studentId: sari.id, reducedTariff: 0 })).status).toBe(201)
    await c.send('POST', '/api/schoolpay/invoices/generate', { typeId: c.gedung.id })
    expect(await gedung(sari.id)).toMatchObject({ month: null, baseTariff: 1000000, tariff: 0 })

    // Rina paid 700.000 already: the preview shows 200.000 becoming overpaid. Months sent for a one-time type are dropped.
    const cash = (await c.json<{ items: PaymentMethod[] }>(c.send('GET', '/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!.id
    await c.send('POST', '/api/schoolpay/payments', { studentId: c.rina.id, methodId: cash, lines: [{ lineId: (await gedung(c.rina.id))!.id, amount: 700000 }] })
    const preview = await c.json<ScholarshipPreview>(c.send('POST', '/api/schoolpay/scholarships/preview', { ...once, startMonth: 7, endMonth: 9 }))
    expect(preview).toEqual({ lines: [{ label: 'Sekali bayar', from: 1000000, to: 500000, paid: 700000, overpaid: 200000 }], overpaid: 200000 })
    const created = await c.json<Scholarship>(c.send('POST', '/api/schoolpay/scholarships', { ...once, startMonth: 7, endMonth: 9 }))
    expect(created).toMatchObject({ typeName: 'Uang Gedung', startMonth: null, endMonth: null, period: 'Sekali bayar', reducedTariff: 500000 })
    expect(await gedung(c.rina.id)).toMatchObject({ tariff: 500000, state: 'lebih' })
    expect((await c.tariffs(c.rina.id))[7]![0]).toBe(300000)

    const again = await c.send('POST', '/api/schoolpay/scholarships', { ...once, reducedTariff: 800000 })
    expect(again.status).toBe(409)
    expect((await again.json<{ error: string }>()).error).toContain('sudah punya beasiswa')
    // Rina's SPP scholarship is separate from her Uang Gedung one.
    expect((await c.send('POST', '/api/schoolpay/scholarships', c.base)).status).toBe(201)
    const recap = await c.json<{ items: ScholarshipRecapRow[] }>(c.send('GET', `/api/schoolpay/scholarships/recap?tahun=${c.year.id}`))
    expect(recap.items[0]).toMatchObject({ scholarships: 3, students: 2, reduction: 1000000 + 500000 + 6 * 200000 })

    const kind = await c.send('PUT', `/api/schoolpay/types/${c.gedung.id}`, { name: 'Uang Gedung', kind: 'monthly', amount: 1000000 })
    expect(kind.status).toBe(409)
    const unused = await c.json<PaymentType>(c.send('POST', `/api/schoolpay/types?tahun=${c.year.id}`, { name: 'Daftar Ulang', kind: 'once', amount: 400000 }))
    expect((await c.send('PUT', `/api/schoolpay/types/${unused.id}`, { name: 'Daftar Ulang', kind: 'monthly', amount: 400000 })).status).toBe(200)

    expect((await c.send('DELETE', `/api/schoolpay/scholarships/${created.id}`)).status).toBe(200)
    expect(await gedung(c.rina.id)).toMatchObject({ tariff: 1000000, state: 'sebagian' })
  })

  it('copies a one-time type\'s scholarship to the type of the same name and kind next year', async () => {
    const c = await setup()
    await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, typeId: c.gedung.id, startMonth: null, endMonth: null, reducedTariff: 250000 })
    await c.send('POST', `/api/schoolpay/types/copy?tahun=${c.next.id}`, { typeIds: [c.gedung.id] })
    await c.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: c.c7a.id, toClassId: c.c8a.id }] })
    const preview = await c.json<ScholarshipCopyPreview>(c.send('GET', `/api/schoolpay/scholarships/copy?tahun=${c.next.id}`))
    expect(preview.items.map(item => [item.studentName, item.typeName, item.startMonth, item.endMonth, item.reducedTariff])).toEqual([['Rina', 'Uang Gedung', null, null, 250000]])
    expect(await c.json(c.send('POST', `/api/schoolpay/scholarships/copy?tahun=${c.next.id}`))).toEqual({ copied: 1, skipped: 0 })
    const list = await c.json<ListPage<Scholarship>>(c.send('GET', `/api/schoolpay/scholarships?tahun=${c.next.id}`))
    expect(list.items.map(item => [item.studentName, item.period])).toEqual([['Rina', 'Sekali bayar']])
  })

  it('imports a pasted list, all rows or none', async () => {
    const c = await setup()
    const rows = [
      { nis: '1001', typeName: 'spp', categoryName: 'yatim', startMonth: 'Juli', endMonth: 'des', reducedTariff: 'Rp 100.000' },
      { nis: '1002', typeName: 'SPP', categoryName: 'Yatim', startMonth: '1', endMonth: '6', reducedTariff: '0', basis: 'SK' },
      { nis: '1001', typeName: 'uang gedung', categoryName: 'Yatim', startMonth: '', endMonth: '', reducedTariff: '500.000' },
    ]
    const bad = await c.json<{ issues: { row: number; field: string }[] }>(c.send('POST', '/api/schoolpay/scholarships/import/preview', { records: [...rows, { nis: '9999', typeName: 'Kursus', categoryName: 'X', startMonth: 'Juni', endMonth: 'Juli', reducedTariff: '' }, { nis: '1002', typeName: 'SPP', categoryName: 'Yatim', startMonth: '', endMonth: '', reducedTariff: '0' }, rows[2]] }))
    expect(bad.issues.filter(issue => issue.row === 3).map(issue => issue.field).sort()).toEqual(['categoryName', 'endMonth', 'nis', 'reducedTariff', 'typeName'])
    // A monthly type needs months; a second Uang Gedung row for the same student clashes with the first.
    expect(bad.issues.filter(issue => issue.row === 4).map(issue => issue.field).sort()).toEqual(['endMonth', 'startMonth'])
    expect(bad.issues.filter(issue => issue.row === 5).map(issue => issue.field)).toEqual(['typeName'])
    expect((await c.send('POST', '/api/schoolpay/scholarships/import', { records: [...rows, { ...rows[0], startMonth: 'Agustus', endMonth: 'Agustus' }] })).status).toBe(400)
    const done = await c.send('POST', '/api/schoolpay/scholarships/import', { records: rows })
    expect(done.status).toBe(201)
    expect((await c.tariffs(c.rina.id))[12]![0]).toBe(100000)
    expect((await c.tariffs(c.budi.id))[6]![0]).toBe(0)
    const list = await c.json<ListPage<Scholarship>>(c.send('GET', '/api/schoolpay/scholarships?q=rina'))
    expect(list.items.map(item => [item.typeName, item.period]).sort()).toEqual([['SPP', 'Juli 2026 – Desember 2026'], ['Uang Gedung', 'Sekali bayar']])
  })

  it('keeps the scholarships of a database made before one-time types had them (migration 0005)', async () => {
    const c = await setup()
    const created = await c.json<Scholarship>(c.send('POST', '/api/schoolpay/scholarships', c.base))
    const rows = await runInDurableObject(db(), (_, state) => {
      const sql = state.storage.sql
      // Rewind to the table of 0001 (months NOT NULL), keeping the row.
      const core = migrations.find(m => m.name === 'schoolpay_0001_core')!.sql
      const table = core.slice(core.indexOf('CREATE TABLE schoolpay_scholarships ('), core.indexOf('CREATE INDEX schoolpay_scholarships_student'))
      sql.exec('CREATE TABLE old_rows AS SELECT * FROM schoolpay_scholarships')
      sql.exec('DROP TABLE schoolpay_scholarships')
      sql.exec(table)
      sql.exec('CREATE INDEX schoolpay_scholarships_student ON schoolpay_scholarships(student_id, type_id)')
      sql.exec('INSERT INTO schoolpay_scholarships SELECT * FROM old_rows')
      sql.exec('DROP TABLE old_rows')
      sql.exec("DELETE FROM _migrations WHERE name = 'schoolpay_0005_scholarship_once'")
      applyMigrations(state.storage)
      return sql.exec<{ id: number; start_month: number; end_month: number }>('SELECT id, start_month, end_month FROM schoolpay_scholarships').toArray()
    })
    expect(rows).toEqual([{ id: created.id, start_month: 7, end_month: 12 }])
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, typeId: c.gedung.id, startMonth: null, endMonth: null })).status).toBe(201)
  })

  it('is for the bendahara only', async () => {
    const c = await setup()
    const kasir = await c.member('kasir1', true)
    expect((await c.send('GET', '/api/schoolpay/scholarships', undefined, kasir.cookie)).status).toBe(403)
    expect((await c.send('GET', '/api/schoolpay/scholarships/1', undefined, kasir.cookie)).status).toBe(403)
    expect((await c.send('POST', '/api/schoolpay/scholarships', c.base, kasir.cookie)).status).toBe(403)
  })
})
