import { expect, it } from 'vitest'
import type { DiscountRow, Invoice, ProgramList, StudentCard } from './contract'
import { addMonths, monthLabel } from './periods'
import { previewEnroll } from './preview'
import { api, currentMonth, enrollIn, json, linesOf, newBranch, newProgram, newStaff, newStudent, newTeacher, paid, run, teacherSession, withSql, type Api } from './test-support'

const URL = '/api/bimbel/discounts'
const define = async (a: Api, name: string, kind: 'percent' | 'fixed', value: number) => (await json<{ id: number }>(await a.post(URL, { name, kind, value }))).id
const card = async (a: Api, student: number) => json<StudentCard>(await a.get(`/api/bimbel/students/${student}/card`))
const feeOf = async (a: Api, student: number, name: string) => (await card(a, student)).enrollments.flatMap(enrollment => enrollment.fees).find(fee => fee.name === name)!
const attach = (a: Api, fee: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/enrollment-fees/${fee}/discounts`, body, cookie)
const end = (a: Api, id: number, cookie = a.admin) => a.post(`/api/bimbel/fee-discounts/${id}/end`, {}, cookie)
const refused = async (response: Response, status: number, error: string) => {
  expect(response.status, error).toBe(status)
  expect(await json(response)).toMatchObject({ error })
}

/** A student in a program with a monthly fee, instalments with a DP and a one-time fee, starting next month. */
async function setup() {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const { today } = await currentMonth(a)
  const next = addMonths(today.slice(0, 7), 1)
  const program = await newProgram(a, 'Intensif', [
    { name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', params: { dueDay: 20 }, amount: 333333 },
    { name: 'Paket', planType: 'installment', params: { dp: 300000, count: 3, dueDay: 5 }, amount: 900000 },
  ])
  const student = await newStudent(a, branch)
  return { a, branch, program, student: student.id, today, next }
}
const amounts = async (student: number, name: string) => (await linesOf(student)).filter(line => line.description.startsWith(name)).map(line => [line.key, line.amount])

it('TC-29: takes percents off before fixed amounts, only in their months and only from their fee', async () => {
  const { a, program, student, next } = await setup()
  const [ten, half, cut] = [await define(a, 'Saudara', 'percent', 10), await define(a, 'Prestasi', 'percent', 50), await define(a, 'Potongan', 'fixed', 50000)]
  await enrollIn(a, student, program.id, { startOn: `${next}-01` })
  const [spp, paket] = [await feeOf(a, student, 'SPP'), await feeOf(a, student, 'Paket')]
  const [second, third, fourth] = [1, 2, 3].map(i => addMonths(next, i)) as [string, string, string]
  for (const [fee, discountId, from, to] of [[spp.id, ten, second, third], [spp.id, half, third, null], [spp.id, cut, third, fourth], [paket.id, cut, second, second]] as const) {
    expect((await attach(a, fee, { discountId, from, to })).status).toBe(201)
  }
  for (const month of [second, third, fourth, addMonths(fourth, 1)]) await run(month)
  expect(await amounts(student, 'SPP')).toEqual([
    [next, 333333], [second, 333333 - 33333], [third, 333333 - 199999 - 50000], [fourth, 333333 - 166666 - 50000], [addMonths(fourth, 1), 333333 - 166666],
  ])
  expect(await amounts(student, 'Paket')).toEqual([['dp', 300000], ['cicil-1', 150000], ['cicil-2', 200000], ['cicil-3', 200000]])
  expect(await amounts(student, 'Pendaftaran')).toEqual([['once', 100000]])
  // The line keeps the full price beside the discount.
  expect(await withSql(sql => sql.exec('SELECT unit_price, discount, amount FROM bimbel_invoice_lines WHERE period_key = ?', third).toArray())).toEqual([{ unit_price: 333333, discount: 249999, amount: 83334 }])
})

it('TC-29: 100% makes an invoice of Rp 0 that is `lunas`; more than the price never goes below it', async () => {
  const { a, branch, student, next } = await setup()
  const program = await newProgram(a, 'Beasiswa', [{ name: 'Les', planType: 'recurring', params: {}, amount: 200000 }])
  const [full, cut] = [await define(a, 'Penuh', 'percent', 100), await define(a, 'Potongan', 'fixed', 500000)]
  await enrollIn(a, student, program.id, { startOn: `${next}-01`, discounts: [{ itemId: program.items.Les, discountId: full }] })
  const [invoice] = (await card(a, student)).invoices
  expect(invoice).toMatchObject({ total: 0, paid: 0, owed: 0, status: 'lunas', lines: [{ amount: 0, discount: 200000 }] })
  const other = await newStudent(a, branch, { name: 'Citra', programId: program.id, startOn: `${next}-01`, discounts: [{ itemId: program.items.Les, discountId: cut }, { itemId: program.items.Les, discountId: full }] })
  expect((await linesOf(other.id)).map(line => line.amount)).toEqual([0])
})

it('TC-29: a definition changed later changes no student, and ending a discount no issued invoice', async () => {
  const { a, program, student, today, next } = await setup()
  const ym = today.slice(0, 7)
  const id = await define(a, 'Saudara', 'fixed', 33333)
  await enrollIn(a, student, program.id, { startOn: `${ym}-01`, discounts: [{ itemId: program.items.SPP, discountId: id }] })
  expect((await a.put(`${URL}/${id}`, { name: 'Kakak adik', kind: 'percent', value: 90 })).status).toBe(200)
  await run(next)
  expect(await amounts(student, 'SPP')).toEqual([[ym, 300000], [next, 300000]])
  const [mine] = (await feeOf(a, student, 'SPP')).discounts
  expect(mine).toMatchObject({ name: 'Saudara', kind: 'fixed', value: 33333, validFrom: ym, validTo: null })

  expect(await json(await end(a, mine!.id))).toEqual({ lastMonth: ym })
  await refused(await end(a, mine!.id), 409, `Diskon ini sudah berakhir setelah ${monthLabel(ym)}.`)
  await run(addMonths(next, 1))
  expect(await amounts(student, 'SPP')).toEqual([[ym, 300000], [next, 300000], [addMonths(next, 1), 333333]])
  // One that has not started is taken away.
  const later = await json<{ id: number }>(await attach(a, (await feeOf(a, student, 'SPP')).id, { discountId: id, from: addMonths(next, 2) }))
  expect(await json(await end(a, later.id))).toEqual({ lastMonth: null })
  expect((await feeOf(a, student, 'SPP')).discounts).toHaveLength(1)
})

it('TC-29: refuses the same discount twice in a month, an inactive one, wrong months and a one-time fee', async () => {
  const { a, program, student, next } = await setup()
  const [id, off] = [await define(a, 'Saudara', 'percent', 10), await define(a, 'Lama', 'percent', 5)]
  await a.put(`${URL}/${off}`, { name: 'Lama', kind: 'percent', value: 5, active: false })
  for (const [discounts, status, error] of [
    [[{ itemId: program.items.Pendaftaran, discountId: id }], 400, 'Diskon hanya untuk komponen yang dipilih, bukan biaya sekali bayar.'],
    [[{ itemId: program.items.SPP, discountId: off }], 409, 'Diskon ini sudah nonaktif.'],
    [[{ itemId: program.items.SPP, discountId: 99 }], 404, 'Diskon tidak ditemukan.'],
    [[{ itemId: program.items.SPP, discountId: id }, { itemId: program.items.SPP, discountId: id }], 400, 'Diskon ini sudah terpasang di bulan yang sama.'],
  ] as const) await refused(await a.post(`/api/bimbel/students/${student}/enrollments`, { programId: program.id, discounts }), status, error)
  expect((await card(a, student)).enrollments).toEqual([])

  await enrollIn(a, student, program.id, { startOn: `${next}-01` })
  const spp = (await feeOf(a, student, 'SPP')).id
  const [second, third] = [addMonths(next, 1), addMonths(next, 2)]
  expect((await attach(a, spp, { discountId: id, from: second, to: second })).status).toBe(201)
  expect((await attach(a, spp, { discountId: id, from: third })).status).toBe(201)
  const twice = 'Diskon ini sudah terpasang di bulan yang sama.'
  for (const [body, status, error] of [
    [{ discountId: id, from: next }, 409, twice], [{ discountId: id, from: addMonths(third, 5), to: addMonths(third, 5) }, 409, twice], [{ discountId: id, from: next, to: second }, 409, twice],
    [{ discountId: off, from: next }, 409, 'Diskon ini sudah nonaktif.'], [{ discountId: id }, 400, 'Bulan pertama wajib diisi.'],
    [{ discountId: id, from: second, to: next }, 400, 'Bulan terakhir tidak boleh sebelum bulan pertama.'], [{ from: next }, 400, 'Pilih diskon.'],
  ] as const) await refused(await attach(a, spp, body), status, error)
  expect((await attach(a, spp, { discountId: id, from: next, to: next })).status).toBe(201)
  await refused(await attach(a, (await feeOf(a, student, 'Pendaftaran')).id, { discountId: id, from: next }), 400, 'Diskon tidak berlaku untuk biaya sekali bayar.')
  await a.post(`/api/bimbel/enrollments/${(await card(a, student)).enrollments[0]!.id}/stop`, { status: 'berhenti' })
  await refused(await attach(a, spp, { discountId: id, from: next }), 409, 'Program ini sudah berakhir.')
})

it('TC-29: only the central admin defines discounts; a branch admin attaches and ends them in the own branch', async () => {
  const { a, branch, program, student, next } = await setup()
  const [staff, away] = [await newStaff(a, 'admin-sby', branch), await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))]
  const teacher = await teacherSession(a, (await newTeacher(a, [branch])).id, 'bu-sari')
  const id = await define(a, 'Saudara', 'percent', 10)
  for (const [body, status, error] of [
    [{ name: 'SAUDARA', kind: 'fixed', value: 1 }, 409, 'Nama diskon sudah dipakai.'], [{ name: ' ', kind: 'fixed', value: 1 }, 400, 'Nama diskon wajib diisi (paling banyak 100 karakter).'],
    [{ name: 'X', kind: 'percent', value: 101 }, 400, 'Persen harus 1 sampai 100.'], [{ name: 'X', kind: 'fixed', value: 0 }, 400, 'Nominal minimal Rp 1.'], [{ name: 'X', value: 1 }, 400, 'Pilih persen atau nominal tetap.'],
  ] as const) await refused(await a.post(URL, body), status, error)
  for (const cookie of [staff, teacher]) for (const response of [await a.get(URL, cookie), await a.post(URL, { name: 'X', kind: 'fixed', value: 1 }, cookie), await a.put(`${URL}/${id}`, { name: 'X', kind: 'fixed', value: 1 }, cookie)]) expect(response.status).toBe(403)

  // The branch admin still sees what may be attached.
  expect((await json<ProgramList>(await a.get('/api/bimbel/programs', staff))).discounts).toEqual([{ id, name: 'Saudara', kind: 'percent', value: 10 }])
  await enrollIn(a, student, program.id, { startOn: `${next}-01` })
  const spp = (await feeOf(a, student, 'SPP')).id
  expect((await attach(a, spp, { discountId: id, from: next }, away)).status).toBe(404)
  expect((await attach(a, spp, { discountId: id, from: next }, teacher)).status).toBe(403)
  const mine = await json<{ id: number }>(await attach(a, spp, { discountId: id, from: next }, staff))
  const list = async () => (await json<{ items: DiscountRow[] }>(await a.get(URL))).items
  expect(await list()).toEqual([{ id, name: 'Saudara', kind: 'percent', value: 10, active: true, students: 1 }])
  expect((await end(a, mine.id, away)).status).toBe(404)
  expect((await end(a, mine.id, teacher)).status).toBe(403)
  expect((await end(a, mine.id, staff)).status).toBe(200)
  expect((await list())[0]!.students).toBe(0)
  const actions = await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action LIKE 'Diskon%' ORDER BY id").toArray().map(row => row.action))
  expect(actions).toEqual(['Diskon dibuat', 'Diskon dipasang', 'Diskon diakhiri'])
})

it('the preview of an enrollment with discounts shows what the server then issues, and the upfront payment is the reduced DP', async () => {
  const { a, branch, program, today } = await setup()
  const id = await define(a, 'Saudara', 'percent', 10)
  const { rounding } = await json<{ rounding: number }>(await a.get('/api/bimbel/defaults'))
  const { items: programs, discounts: [discount] } = await json<ProgramList>(await a.get(`/api/bimbel/programs?cabang=${branch}`))
  const picked = [{ itemId: program.items.SPP!, discount: discount! }, { itemId: program.items.Paket!, discount: discount! }]
  const preview = previewEnroll(programs.find(item => item.id === program.id)!.items, 3, today, 0, today, rounding, picked)
  const student = await newStudent(a, branch, { name: 'Dewi', programId: program.id, startOn: today, discounts: picked.map(({ itemId }) => ({ itemId, discountId: id })) })
  const issued = (await json<{ items: Invoice[] }>(await a.get(`/api/bimbel/students/${student.id}/invoices`))).items
  expect(preview.invoices.map(invoice => [invoice.dueOn, invoice.lines.map(line => [line.description, line.amount - line.discount, line.discount])])).toEqual(issued.map(invoice => [invoice.dueOn, invoice.lines.map(line => [line.description, line.amount, line.discount])]))
  expect(preview.upfront).toBe(100000 + 270000)
  expect(preview.later.map(period => period.amount! - period.discount)).toEqual([180000, 180000, 180000])
  await paid(a, student.id, issued.map(invoice => [invoice.id, invoice.owed]))
  expect((await card(a, student.id)).invoices.map(invoice => invoice.status)).toEqual(issued.map(() => 'lunas'))
})
