import { describe, expect, it } from 'vitest'
import type { ArrearsRow, InvoiceDetail, InvoiceList, ProgramReport } from './contract'
import { addMonths } from './periods'
import { api, currentMonth, enrollIn, json, linesOf, newBranch, newProgram, newStaff, newStudent, withSql } from './test-support'

const spp = { name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 200000 } as const

/** Two branches with a student each in one program, enrolled since this month. */
async function setup() {
  const a = await api()
  const [sby, mlg] = [await newBranch(a, 'SBY'), await newBranch(a, 'MLG')]
  const program = await newProgram(a, 'Intensif', [spp])
  const budi = (await newStudent(a, sby)).id
  const ani = (await newStudent(a, mlg, { name: 'Ani' })).id
  const { today, year, month } = await currentMonth(a)
  const ym = today.slice(0, 7)
  for (const id of [budi, ani]) await enrollIn(a, id, program.id, { startOn: `${ym}-01` })
  return { a, sby, mlg, program, budi, ani, today, year, month, ym }
}

describe('invoices', () => {
  it('TC-09: a month generated again creates nothing, for all branches and for one; only past and current months', async () => {
    const { a, sby, budi, ani, year, month, ym } = await setup()
    const generate = (body: unknown, query = '') => a.post(`/api/bimbel/invoices/generate${query}`, body)
    expect(await json(await generate({ year, month }))).toEqual({ created: 0, existing: 2, noPrice: [] })
    const { invoice } = (await linesOf(budi))[0]!
    await a.post(`/api/bimbel/invoices/${invoice}/void`, { reason: 'Uji', again: true })
    expect(await json(await generate({ year, month }, `?cabang=${sby}`))).toEqual({ created: 1, existing: 0, noPrice: [] })
    expect(await json(await generate({ year, month }))).toEqual({ created: 0, existing: 2, noPrice: [] })
    const [y, m] = addMonths(ym, 1).split('-').map(Number)
    expect(await json(await generate({ year: y, month: m }))).toEqual({ error: 'Tagihan hanya dibuat untuk bulan ini atau bulan yang sudah lewat.' })
    expect((await generate({ year, month: 13 })).status).toBe(400)
    // On leave, archived: skipped. Numbers go on per branch.
    await a.post(`/api/bimbel/students/${ani}/status`, { status: 'cuti', date: `${ym}-01` })
    await a.post(`/api/bimbel/students/${budi}/archive`, { archived: true })
    expect(await json(await generate({ year, month }))).toEqual({ created: 0, existing: 0, noPrice: [] })
    expect((await linesOf(budi)).map(line => line.number)).toEqual([`INV/SBY/${year}/000001`, `INV/SBY/${year}/000002`])
  })

  it('lists the month invoices are due in, with totals, state filter and search by number', async () => {
    const { a, sby, budi, ani, ym, year } = await setup()
    const list = async (query: string) => json<InvoiceList>(await a.get(`/api/bimbel/invoices?${query}`))
    await withSql(sql => { sql.exec('UPDATE bimbel_invoices SET paid = 50000, owed = 150000 WHERE student_id = ?', budi) })
    const all = await list(`bulan=${ym}`)
    expect(all.items.map(row => [row.studentName, row.status, row.lines.length])).toEqual([['Ani', 'belum_bayar', 1], ['Budi Santoso', 'sebagian', 1]])
    expect(all.totals).toEqual({ billed: 400000, paid: 50000, owed: 350000 })
    expect((await list(`bulan=${ym}&cabang=${sby}`)).totals.billed).toBe(200000)
    expect((await list(`bulan=${ym}&status=sebagian`)).items.map(row => row.studentId)).toEqual([budi])
    expect((await list(`bulan=${ym}&q=INV/MLG/${year}/000001`)).items.map(row => row.studentId)).toEqual([ani])
    expect((await list(`bulan=${addMonths(ym, 1)}`)).items).toEqual([])
  })

  it('TC-26: a paid invoice cannot be voided, one of Rp 0 is settled at once, and overdue starts the day after the due date', async () => {
    const { a, sby, budi, ani, today } = await setup()
    const invoice = (await linesOf(budi))[0]!.invoice
    const drop = (body: unknown) => a.post(`/api/bimbel/invoices/${invoice}/void`, body)
    expect(await json(await drop({}))).toMatchObject({ error: 'Alasan pembatalan wajib diisi.' })
    await withSql(sql => { sql.exec('UPDATE bimbel_invoices SET paid = 1, owed = 199999, due_on = ? WHERE id = ?', today, invoice) })
    const refused = await drop({ reason: 'Salah' })
    expect(refused.status).toBe(409)
    expect(await json(refused)).toEqual({ error: 'Tagihan ini sudah menerima pembayaran. Batalkan kwitansinya dulu atau buat nota kredit.' })

    const arrears = async () => (await json<{ items: ArrearsRow[] }>(await a.get('/api/bimbel/invoices/overdue'))).items
    expect(await arrears()).toEqual([])
    await withSql(sql => { sql.exec("UPDATE bimbel_invoices SET due_on = date(?, '-1 day') WHERE id = ?", today, invoice) })
    expect(await arrears()).toMatchObject([{ studentId: budi, owed: 199999, invoices: [{ id: invoice, lines: [{ category: 'SPP' }] }] }])
    await a.post(`/api/bimbel/students/${budi}/archive`, { archived: true })
    expect(await arrears()).toEqual([])

    const free = await newProgram(a, 'Beasiswa', [{ ...spp, amount: 0 }], sby)
    const eka = await newStudent(a, sby, { name: 'Eka' })
    await enrollIn(a, eka.id, free.id)
    const zero = (await linesOf(eka.id))[0]!
    expect(await json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${zero.invoice}`))).toMatchObject({ total: 0, owed: 0, status: 'lunas', payments: [] })
    expect(await linesOf(ani)).toHaveLength(1)
  })

  it('TC-27: another branch answers 404, a teacher 403', async () => {
    const { a, sby, mlg, budi, ani, ym, year, month } = await setup()
    const staff = await newStaff(a, 'admin-sby', sby)
    const other = (await linesOf(ani))[0]!.invoice
    const enrollment = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_enrollments WHERE student_id = ?', ani).one().id)
    for (const response of [
      await a.get(`/api/bimbel/invoices/${other}`, staff), await a.post(`/api/bimbel/invoices/${other}/void`, { reason: 'x' }, staff), await a.get(`/api/bimbel/students/${ani}/invoices`, staff),
      await a.post(`/api/bimbel/enrollments/${enrollment}/stop`, { status: 'berhenti' }, staff), await a.get(`/api/bimbel/invoices?cabang=${mlg}`, staff), await a.get(`/api/bimbel/price-offers?cabang=${mlg}`, staff),
      await a.post(`/api/bimbel/invoices/generate?cabang=${mlg}`, { year, month }, staff), await a.get(`/api/bimbel/reports/programs?cabang=${mlg}`, staff),
    ]) expect(response.status).toBe(404)
    expect((await json<InvoiceList>(await a.get(`/api/bimbel/invoices?bulan=${ym}`, staff))).items.map(row => row.studentId)).toEqual([budi])
    const { cookie } = await a.member('orang')
    for (const path of ['invoices', 'invoices/overdue', `invoices/${other}`, `students/${budi}/invoices`, 'price-offers', 'reports/programs']) expect((await a.get(`/api/bimbel/${path}`, cookie)).status, path).toBe(403)
  })

  it('reports billed and paid per program and category, equal to the totals of the list', async () => {
    const { a, sby, budi, ym } = await setup()
    const extra = await newProgram(a, 'Komputer', [{ ...spp, name: 'Kursus', amount: 90000 }], sby)
    await enrollIn(a, budi, extra.id, { startOn: `${ym}-01` })
    const report = await json<ProgramReport>(await a.get(`/api/bimbel/reports/programs?bulan=${ym}`))
    expect(report.items).toEqual([{ program: 'Intensif', category: 'SPP', billed: 400000, credited: 0, paid: 0 }, { program: 'Komputer', category: 'Kursus', billed: 90000, credited: 0, paid: 0 }])
    const { totals } = await json<InvoiceList>(await a.get(`/api/bimbel/invoices?bulan=${ym}`))
    expect(report.items.reduce((sum, row) => sum + row.billed, 0)).toBe(totals.billed)
  })
})
