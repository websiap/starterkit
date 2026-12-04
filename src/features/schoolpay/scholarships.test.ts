import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AuditRow, PaymentMethod, PaymentType, Scholarship, ScholarshipCategory, ScholarshipPreview, ScholarshipRecapRow, StudentInvoices } from './contract'
import { school } from './test-support'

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

  it('refuses overlapping months, a one-time type, an inactive category and an end before the start', async () => {
    const c = await setup()
    await c.send('POST', '/api/schoolpay/scholarships', c.base)
    const overlap = await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, startMonth: 12, endMonth: 2 })
    expect(overlap.status).toBe(409)
    expect((await overlap.json<{ error: string }>()).error).toContain('bertumpang tindih')
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, startMonth: 1, endMonth: 6, reducedTariff: 150000 })).status).toBe(201)
    expect((await c.send('POST', '/api/schoolpay/scholarships', { ...c.base, typeId: c.gedung.id })).status).toBe(400)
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

  it('imports a pasted list, all rows or none', async () => {
    const c = await setup()
    const rows = [
      { nis: '1001', typeName: 'spp', categoryName: 'yatim', startMonth: 'Juli', endMonth: 'des', reducedTariff: 'Rp 100.000' },
      { nis: '1002', typeName: 'SPP', categoryName: 'Yatim', startMonth: '1', endMonth: '6', reducedTariff: '0', basis: 'SK' },
    ]
    const bad = await c.json<{ issues: { row: number; field: string }[] }>(c.send('POST', '/api/schoolpay/scholarships/import/preview', { records: [...rows, { nis: '9999', typeName: 'Uang Gedung', categoryName: 'X', startMonth: 'Juni', endMonth: 'Juli', reducedTariff: '' }] }))
    expect(bad.issues.filter(issue => issue.row === 2).map(issue => issue.field).sort()).toEqual(['categoryName', 'endMonth', 'nis', 'reducedTariff', 'typeName'])
    expect((await c.send('POST', '/api/schoolpay/scholarships/import', { records: [...rows, { ...rows[0], startMonth: 'Agustus', endMonth: 'Agustus' }] })).status).toBe(400)
    const done = await c.send('POST', '/api/schoolpay/scholarships/import', { records: rows })
    expect(done.status).toBe(201)
    expect((await c.tariffs(c.rina.id))[12]![0]).toBe(100000)
    expect((await c.tariffs(c.budi.id))[6]![0]).toBe(0)
  })

  it('is for the bendahara only', async () => {
    const c = await setup()
    const kasir = await c.member('kasir1', true)
    expect((await c.send('GET', '/api/schoolpay/scholarships', undefined, kasir.cookie)).status).toBe(403)
    expect((await c.send('GET', '/api/schoolpay/scholarships/1', undefined, kasir.cookie)).status).toBe(403)
    expect((await c.send('POST', '/api/schoolpay/scholarships', c.base, kasir.cookie)).status).toBe(403)
  })
})
