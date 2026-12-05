import { describe, expect, it } from 'vitest'
import type { PaymentType, Preparation, PromotionResult, Scholarship, ScholarshipCategory, StudentInvoices, YearGeneration } from './contract'
import { nextYearStatus } from './preparation'
import { school, withSql } from './test-support'

describe('next year status', () => {
  it('follows the year after the active one, and says when the active year has ended', async () => {
    const s = await school()
    const status = (activeStart: number, day: string) => withSql(sql => nextYearStatus(sql, activeStart, day))
    expect(await status(2026, '2027-01-02')).toEqual({ id: s.next.id, name: '2027/2028', classes: 1, types: 0, students: 0, uninvoiced: 0, late: false })
    const daftarUlang = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.next.id}`, { name: 'Daftar Ulang', kind: 'once', amount: 500000 }))
    await s.add('2001', 'Pendaftar Baru', s.c8a.id)
    expect(await status(2026, '2027-03-01')).toMatchObject({ types: 1, students: 1, uninvoiced: 1, late: false })
    await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: daftarUlang.id })
    expect(await status(2026, '2027-07-01')).toMatchObject({ uninvoiced: 0, late: true })
    expect(await status(2027, '2028-01-01')).toEqual({ id: null, name: '2028/2029', classes: 0, types: 0, students: 0, uninvoiced: 0, late: false })
  })
})

describe('preparing the next year', () => {
  it('copies classes, moves whole classes up, registers new students there, and invoices every type at once', async () => {
    const s = await school()
    const prep = () => s.json<Preparation>(s.send('GET', '/api/schoolpay/preparation'))
    const rina = await s.add('1001', 'Rina')
    await s.add('1002', 'Budi')
    await s.add('1003', 'Sari', s.c7b.id)
    await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, grades: [{ grade: 8, amount: 350000 }] }))

    // Classes: the previous year's names and grades, once. 8A exists already.
    await s.send('POST', `/api/schoolpay/classes?tahun=${s.year.id}`, { name: '8A', grade: 8 })
    // Only the ticked classes, and only classes of the year before.
    expect((await s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`, { classIds: [] })).status).toBe(400)
    expect((await s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`, { classIds: ['x'] })).status).toBe(400)
    const own = await s.json<{ id: number }>(s.send('POST', `/api/schoolpay/classes?tahun=${s.next.id}`, { name: '9Z', grade: 9 }))
    expect((await s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`, { classIds: [own.id] })).status).toBe(400)
    await s.send('DELETE', `/api/schoolpay/classes/${own.id}`)
    expect(await s.json(s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`, { classIds: [s.c7b.id] }))).toEqual({ copied: 1, skipped: 0 })
    expect(await s.json(s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`))).toEqual({ copied: 1, skipped: 2 })
    expect(await s.json(s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`))).toEqual({ copied: 0, skipped: 3 })
    expect((await s.send('POST', `/api/schoolpay/classes/copy?tahun=${s.year.id}`)).status).toBe(409)
    let state = await prep()
    expect(state.next).toMatchObject({ id: s.next.id, classes: 3, students: 0 })
    const target = (name: string) => state.targets.find(c => c.name === name)!.id
    // 7A → 8A by name; 7B → 8A as the only grade-8 class; 8A has no grade-9 class next year, so no suggestion.
    expect(state.classes.map(c => [c.name, c.students, c.waiting, c.suggestedToId])).toEqual([
      ['7A', 2, 2, target('8A')], ['7B', 1, 1, target('8A')], ['8A', 0, 0, null],
    ])

    // Types: copied from the active year; then promotion of whole classes, checked before writing.
    const spp = (await s.json<{ items: PaymentType[] }>(s.send('GET', `/api/schoolpay/types?tahun=${s.year.id}`))).items[0]!
    await s.send('POST', `/api/schoolpay/types/copy?tahun=${s.next.id}`, { typeIds: [spp.id] })
    expect((await s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [] })).status).toBe(400)
    expect((await s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: s.c7a.id, toClassId: s.c7b.id }] })).status).toBe(400)
    expect((await s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: s.c7a.id, toClassId: target('8A') }, { fromClassId: s.c7a.id, toClassId: target('8A') }] })).status).toBe(400)
    expect(await s.json<PromotionResult>(s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: s.c7a.id, toClassId: target('8A') }] }))).toEqual({ moved: 2, graduated: 0, skipped: [] })
    expect(await s.json<PromotionResult>(s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: s.c7a.id, toClassId: target('8A') }] }))).toEqual({ moved: 0, graduated: 0, skipped: [] })
    state = await prep()
    expect(state.classes[0]).toMatchObject({ name: '7A', students: 2, waiting: 0 })

    // A new student registered straight into next year's class, by import into that year.
    const records = [{ nis: '3001', name: 'Pendaftar', className: '7A' }]
    expect((await s.json<{ issues: unknown[] }>(s.send('POST', `/api/schoolpay/students/import/preview?tahun=${s.next.id}`, { records }))).issues).toEqual([])
    expect(await s.json(s.send('POST', `/api/schoolpay/students/import?tahun=${s.next.id}`, { records }))).toEqual({ created: 1 })
    const newcomer = (await s.list(`?tahun=${s.next.id}&q=Pendaftar`)).items[0]!
    expect(newcomer).toMatchObject({ className: '7A' })
    expect((await s.list('?q=Pendaftar')).items[0]).toMatchObject({ className: null })

    // Invoices: the preview counts per type, generation makes them once. The newcomer's next-year type is "belum ditagih" until then.
    expect((await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${newcomer.id}/invoices`))).missing).toEqual([{ typeId: expect.any(Number), name: 'SPP', kind: 'monthly', amount: 300000, yearName: '2027/2028' }])
    expect((await prep()).generation).toMatchObject({ create: 3, types: [{ name: 'SPP', create: 3, skipped: 0 }] })
    expect(await s.json<YearGeneration>(s.send('POST', `/api/schoolpay/invoices/generate/year?tahun=${s.next.id}`))).toMatchObject({ create: 3 })
    expect((await prep()).generation).toMatchObject({ create: 0, types: [{ create: 0, skipped: 3 }] })
    const rinaNext = (await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${rina.id}/invoices`))).invoices.find(i => i.yearName === '2027/2028')!
    expect(rinaNext).toMatchObject({ typeName: 'SPP', tariff: 12 * 350000 })

    const kasir = (await s.member('kasir1', true)).cookie
    for (const [method, path] of [['GET', '/api/schoolpay/preparation'], ['POST', `/api/schoolpay/classes/copy?tahun=${s.next.id}`], ['POST', `/api/schoolpay/invoices/generate/year?tahun=${s.next.id}`]] as const)
      expect((await s.send(method, path, method === 'POST' ? {} : undefined, kasir)).status).toBe(403)
  })

  it('copies the scholarships that still apply into the next year, and retariffs invoices made already', async () => {
    const s = await school()
    const prep = () => s.json<Preparation>(s.send('GET', '/api/schoolpay/preparation'))
    const rina = await s.add('1001', 'Rina')
    const budi = await s.add('1002', 'Budi')
    const sari = await s.add('1003', 'Sari', s.c7b.id)
    const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, grades: [{ grade: 8, amount: 350000 }] }))
    await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
    const yatim = await s.json<ScholarshipCategory>(s.send('POST', '/api/schoolpay/scholarship-categories', { name: 'Yatim' }))
    const give = (studentId: number, typeId: number, startMonth: number, endMonth: number, reducedTariff: number) =>
      s.json<Scholarship>(s.send('POST', '/api/schoolpay/scholarships', { studentId, typeId, categoryId: yatim.id, startMonth, endMonth, reducedTariff, basis: 'SK 12/2026' }))
    await give(rina.id, spp.id, 7, 12, 100000)
    await give(rina.id, spp.id, 1, 6, 150000)
    await give(budi.id, spp.id, 7, 6, 100000)
    await give(sari.id, spp.id, 7, 6, 100000)
    expect((await prep()).scholarshipsToCopy).toEqual({ total: 4, copyable: 0 })
    expect((await s.send('POST', `/api/schoolpay/scholarships/copy?tahun=${s.next.id}`)).status).toBe(409)

    // Next year: SPP copied (350.000 for grade 8), 7A moved up to 8A and invoiced; Sari (7B) has no class there yet.
    await s.send('POST', `/api/schoolpay/types/copy?tahun=${s.next.id}`, { typeIds: [spp.id] })
    const nextSpp = (await s.json<{ items: PaymentType[] }>(s.send('GET', `/api/schoolpay/types?tahun=${s.next.id}`))).items[0]!
    await s.send('POST', '/api/schoolpay/students/promote-classes', { moves: [{ fromClassId: s.c7a.id, toClassId: s.c8a.id }] })
    await s.send('POST', `/api/schoolpay/invoices/generate/year?tahun=${s.next.id}`)
    // Budi already has one for January–March next year, so his whole-year one would overlap.
    await give(budi.id, nextSpp.id, 1, 3, 200000)
    expect((await prep()).scholarshipsToCopy).toEqual({ total: 4, copyable: 2 })

    expect((await s.send('POST', `/api/schoolpay/scholarships/copy?tahun=${s.next.id}`, {}, (await s.member('kasir1', true)).cookie)).status).toBe(403)
    expect(await s.json(s.send('POST', `/api/schoolpay/scholarships/copy?tahun=${s.next.id}`))).toEqual({ copied: 2, skipped: 2 })
    expect((await s.send('POST', `/api/schoolpay/scholarships/copy?tahun=${s.next.id}`)).status).toBe(409)
    const state = await prep()
    expect([state.scholarships, state.scholarshipsToCopy]).toEqual([3, { total: 4, copyable: 0 }])
    const lines = (await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${rina.id}/invoices`))).invoices.find(i => i.yearName === '2027/2028')!.lines
    expect([...new Set(lines.map(line => `${line.month}:${line.tariff}:${line.baseTariff}`))].slice(0, 7)).toEqual(['7:100000:350000', '8:100000:350000', '9:100000:350000', '10:100000:350000', '11:100000:350000', '12:100000:350000', '1:150000:350000'])
  })
})
