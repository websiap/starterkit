import { describe, expect, it } from 'vitest'
import type { Invoice, PriceOffers, ProgramList, StudentCard } from './contract'
import { addMonths, dueIn, monthLabel } from './periods'
import { billedAgain } from './preview'
import { api, currentMonth, enrollIn, json, linesOf, newBranch, newPrice, newProgram, newStaff, newStudent, run, withSql, type Api } from './test-support'

/** A branch, its student in grade 3, and this month. */
async function setup() {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const student = await newStudent(a, branch)
  const { today } = await currentMonth(a)
  return { a, branch, student: student.id, today, ym: today.slice(0, 7) }
}
const enroll = (a: Api, studentId: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/students/${studentId}/enrollments`, body, cookie)
const spp = { name: 'SPP', planType: 'recurring', params: { dueDay: 20 }, amount: 200000 } as const
const keys = async (studentId: number) => (await linesOf(studentId)).map(line => line.key)

describe('enrolling', () => {
  it('TC-19: copies plan and price and issues what is due, one invoice per due date; optional items only when chosen', async () => {
    const { a, student, ym } = await setup()
    const next = addMonths(ym, 1)
    const program = await newProgram(a, 'Intensif', [
      { name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, spp, { name: 'Paket', planType: 'installment', params: { dp: 400000, count: 3, dueDay: 1 }, amount: 1000000 },
      { name: 'Modul', planType: 'one_time', amount: 75000, required: false }, { name: 'Kaos', planType: 'one_time', amount: 90000, required: false },
    ])
    const response = await enroll(a, student, { programId: program.id, startOn: `${next}-01`, items: [program.items.Modul], discount: 120000 })
    expect(response.status).toBe(201)
    expect(await json(response)).toMatchObject({ invoices: 2, notices: [] })
    const year = Number((await currentMonth(a)).today.slice(0, 4))
    // The discount fills the one-time lines in order: 100,000 off the registration, 20,000 off the module.
    expect((await linesOf(student)).map(line => [line.number, line.key, line.dueOn, line.amount])).toEqual([
      [`INV/SBY/${year}/000001`, 'once', `${next}-01`, 0], [`INV/SBY/${year}/000001`, 'dp', `${next}-01`, 400000], [`INV/SBY/${year}/000001`, 'once', `${next}-01`, 55000], [`INV/SBY/${year}/000002`, next, `${next}-20`, 200000],
    ])
    const open = (await json<{ items: Invoice[] }>(await a.get(`/api/bimbel/students/${student}/invoices`))).items
    expect(open[0]).toMatchObject({ total: 455000, paid: 0, owed: 455000, status: 'belum_bayar', lines: [{ description: 'Pendaftaran', category: 'Pendaftaran', amount: 0, discount: 100000 }, { description: 'Paket, DP', discount: 0 }, { description: 'Modul', amount: 55000, discount: 20000 }] })
    // The next months bring the instalments; running again brings nothing.
    expect(await run(next)).toEqual({ created: 0, existing: 2, noPrice: [] })
    expect(await run(addMonths(next, 1))).toEqual({ created: 2, existing: 0, noPrice: [] })

    const twice = await enroll(a, student, { programId: program.id })
    expect(twice.status).toBe(409)
    expect(await json(twice)).toEqual({ error: 'Siswa sudah terdaftar di program ini.' })
  })

  it('refuses a wrong program, item, date, discount and student, and then saves nothing', async () => {
    const { a, branch, student, today } = await setup()
    const other = await newBranch(a, 'MLG')
    const program = await newProgram(a, 'Intensif', [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, spp])
    const elsewhere = await newProgram(a, 'Privat', [spp], other)
    const empty = await newProgram(a, 'Kosong', [])
    const away = await newStudent(a, branch, { name: 'Cuti' })
    await a.post(`/api/bimbel/students/${away.id}/status`, { status: 'cuti' })
    const staff = await newStaff(a, 'admin-mlg', other)
    for (const [studentId, body, status, error, cookie] of [
      [student, { programId: elsewhere.id }, 404, 'Program tidak ditemukan.'],
      [student, { programId: empty.id }, 409, 'Program ini belum punya komponen biaya untuk siswa ini.'],
      [student, { programId: program.id, items: [elsewhere.items.SPP] }, 400, 'Komponen biaya tidak valid.'],
      [student, { programId: program.id, startOn: `${Number(today.slice(0, 4)) + 2}-01-01` }, 400, 'Tanggal mulai paling jauh 12 bulan dari hari ini.'],
      [student, { programId: program.id, discount: 100001 }, 400, 'Diskon melebihi biaya pendaftaran.'],
      [away.id, { programId: program.id }, 409, 'Hanya siswa aktif yang bisa didaftarkan ke program.'],
      [student, { programId: program.id }, 404, 'Siswa tidak ditemukan.', staff],
    ] as const) {
      const response = await enroll(a, studentId, body, cookie)
      expect(response.status, error).toBe(status)
      expect(await json(response)).toMatchObject({ error })
    }
    await a.put(`/api/bimbel/programs/${program.id}`, { name: 'Intensif', active: false })
    expect(await json(await enroll(a, student, { programId: program.id }))).toEqual({ error: 'Program ini tidak menerima pendaftaran baru.' })
    expect(await withSql(sql => sql.exec('SELECT (SELECT count(*) FROM bimbel_enrollments) + (SELECT count(*) FROM bimbel_invoices) + (SELECT count(*) FROM bimbel_invoice_counters) AS n').one().n)).toBe(0)
  })

  it('bills every month from a start in the past at once, due today', async () => {
    const { a, student, today, ym } = await setup()
    const program = await newProgram(a, 'Intensif', [{ ...spp, params: { dueDay: 1 } }])
    await enrollIn(a, student, program.id, { startOn: `${addMonths(ym, -2)}-10` })
    const lines = await linesOf(student)
    expect(lines.map(line => line.key)).toEqual([addMonths(ym, -2), addMonths(ym, -1), ym])
    expect(new Set(lines.map(line => line.dueOn))).toEqual(new Set([today]))
    expect(new Set(lines.map(line => line.invoice)).size).toBe(1)
  })
})

describe('plans over the months', () => {
  it('TC-21: intervals hit the right months, `periods` ends the plan, a due day 31 is clamped, the first period is prorated', async () => {
    const { a, student, ym } = await setup()
    const start = addMonths(ym, 1)
    const program = await newProgram(a, 'Campur', [
      { name: 'SPP', planType: 'recurring', params: { interval: 1, periods: 4, dueDay: 31, prorate: true }, amount: 300000 },
      { name: 'Semester', planType: 'recurring', params: { interval: 6, dueDay: 31 }, amount: 900000 },
    ])
    await enrollIn(a, student, program.id, { startOn: `${start}-11` })
    for (let i = 0; i <= 13; i++) await run(addMonths(start, i))
    const lines = await linesOf(student)
    const monthly = lines.filter(line => line.description.startsWith('SPP'))
    expect(monthly.map(line => [line.key, line.dueOn])).toEqual([0, 1, 2, 3].map(i => [addMonths(start, i), dueIn(addMonths(start, i), 31)]))
    const days = Number(dueIn(start, 31).slice(8))
    expect(monthly.map(line => line.amount)).toEqual([Math.floor(300000 * (days - 10) / days / 1000) * 1000, 300000, 300000, 300000])
    expect(lines.filter(line => line.description.startsWith('Semester')).map(line => line.key)).toEqual([start, addMonths(start, 6), addMonths(start, 12)])
  })

  it('TC-22: a voided month neither shifts nor prolongs a plan, and comes back once only when it may be billed again', async () => {
    const { a, student, ym } = await setup()
    const program = await newProgram(a, 'Enam bulan', [{ ...spp, params: { periods: 6, dueDay: 20 } }])
    await enrollIn(a, student, program.id, { startOn: `${ym}-01` })
    const months = [0, 1, 2, 3, 4, 5].map(i => addMonths(ym, i))
    await run(months[1]!)
    const second = async () => (await linesOf(student)).filter(line => line.key === months[1] && !line.voided)
    const drop = async (again: boolean) => expect((await a.post(`/api/bimbel/invoices/${(await second())[0]!.invoice}/void`, { reason: 'Libur', again })).status).toBe(200)
    await drop(false)
    for (const month of [...months, addMonths(ym, 6), addMonths(ym, 7)]) await run(month)
    expect(await keys(student)).toEqual(months)
    expect(await second()).toEqual([])

    const third = (await linesOf(student)).find(line => line.key === months[2])!
    expect((await a.post(`/api/bimbel/invoices/${third.invoice}/void`, { reason: 'Salah', again: true })).status).toBe(200)
    expect(await run(months[2]!)).toMatchObject({ created: 1 })
    expect(await run(months[2]!)).toEqual({ created: 0, existing: 1, noPrice: [] })
    expect((await linesOf(student)).filter(line => line.key === months[2]).map(line => line.voided)).toEqual([1, 0])
  })

  it('TC-23: instalments add up, go on after stopping, and stop with `waive`; later recurring periods are voided', async () => {
    const { a, student, ym } = await setup()
    const program = await newProgram(a, 'Paket', [{ name: 'Paket', planType: 'installment', params: { dp: 100000, count: 3, dueDay: 1 }, amount: 1100000 }, { ...spp, params: { dueDay: 1 } }])
    const id = await enrollIn(a, student, program.id, { startOn: `${addMonths(ym, -1)}-01` })
    // Issued so far: DP, SPP of last month, instalment 1 and SPP of this month.
    expect((await keys(student)).sort()).toEqual([addMonths(ym, -1), ym, 'cicil-1', 'dp'].sort())
    const stop = (body: unknown) => a.post(`/api/bimbel/enrollments/${id}/stop`, body)
    expect((await stop({ status: 'berhenti', endOn: `${addMonths(ym, 1)}-01` })).status).toBe(400)
    expect((await stop({ status: 'aktif' })).status).toBe(400)
    const result = await json<{ voided: number; kept: string[] }>(await stop({ status: 'berhenti', endOn: `${addMonths(ym, -1)}-28` }))
    // Everything so far was due today or before, so it is one invoice; it stays and is named.
    expect(result.voided).toBe(0)
    expect(result.kept).toHaveLength(1)
    expect(await withSql(sql => sql.exec('SELECT status, end_on FROM bimbel_enrollments WHERE id = ?', id).one())).toEqual({ status: 'berhenti', end_on: `${addMonths(ym, -1)}-28` })

    const next = addMonths(ym, 1)
    expect(await run(next)).toMatchObject({ created: 1 })
    const issued = (await linesOf(student)).filter(line => line.key === 'cicil-2')
    expect(issued).toHaveLength(1)
    const plain = await stop({ status: 'selesai' })
    expect(plain.status).toBe(409)
    expect(await json(plain)).toEqual({ error: 'Program ini sudah berakhir.' })
    expect(await json(await stop({ waive: true }))).toMatchObject({ voided: 1 })
    expect(await run(addMonths(ym, 2))).toEqual({ created: 0, existing: 0, noPrice: [] })
    expect((await stop({ waive: true })).status).toBe(409)
  })

  it('voids the unpaid recurring months after the end, and keeps a part-paid one', async () => {
    const { a, student, ym } = await setup()
    const program = await newProgram(a, 'Bulanan', [spp])
    const id = await enrollIn(a, student, program.id, { startOn: `${addMonths(ym, 1)}-05` })
    await run(addMonths(ym, 2)); await run(addMonths(ym, 3))
    const paid = (await linesOf(student))[1]!
    await withSql(sql => { sql.exec('UPDATE bimbel_invoices SET paid = 50000, owed = 150000 WHERE id = ?', paid.invoice) })
    // It never started, so it may end today: everything unpaid goes.
    expect(await json(await a.post(`/api/bimbel/enrollments/${id}/stop`, { status: 'berhenti' }))).toEqual({ voided: 2, kept: [paid.number], debt: 0, billed: null })
    expect((await linesOf(student)).map(line => [line.voided, line.owed])).toEqual([[1, 0], [0, 150000], [1, 0]])
    expect(await run(addMonths(ym, 4))).toEqual({ created: 0, existing: 0, noPrice: [] })
  })
})

describe('TC-42: a student who comes back', () => {
  const billedOf = async (a: Api, id: number, cookie = a.admin) => (await json<StudentCard>(await a.get(`/api/bimbel/students/${id}/card`, cookie))).billed

  it('is warned about what is billed a second time, and may still be enrolled', async () => {
    const { a, branch, student, ym } = await setup()
    const program = await newProgram(a, 'Bulanan', [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, spp, { name: 'Modul', planType: 'one_time', amount: 50000, required: false }])
    const items = (await json<ProgramList>(await a.get(`/api/bimbel/programs?cabang=${branch}`))).items.find(item => item.id === program.id)!.items
    const chosen = items.filter(item => item.required)
    const first = await enrollIn(a, student, program.id, { startOn: `${ym}-01`, items: [program.items.Modul] })
    expect(await billedOf(a, student)).toEqual([]) // an active enrollment cannot be doubled
    expect((await a.post(`/api/bimbel/enrollments/${first}/stop`, { status: 'berhenti' })).status).toBe(200)

    const billed = await billedOf(a, student)
    const names = (list: typeof items, startOn: string) => billedAgain(list, startOn, billed).map(line => line.description).sort()
    expect(names(chosen, `${ym}-15`)).toEqual(['Pendaftaran', `SPP ${monthLabel(ym)}`])
    expect(names(items, `${ym}-15`)).toEqual(['Modul', 'Pendaftaran', `SPP ${monthLabel(ym)}`])
    // From next month on only the one-time fee is billed again.
    expect(names(chosen, `${addMonths(ym, 1)}-01`)).toEqual(['Pendaftaran'])
    expect(billed.every(line => line.number?.startsWith('INV/SBY/'))).toBe(true)
    // Another program shares no fee item.
    const other = await newProgram(a, 'Lain', [spp])
    expect(billedAgain([{ id: other.items.SPP! }], `${ym}-01`, billed)).toEqual([])
    // Another branch sees nothing of it.
    const staff = await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))
    expect((await a.get(`/api/bimbel/students/${student}/card`, staff)).status).toBe(404)

    // The warning is right, and only a warning: saving bills both a second time.
    expect((await enroll(a, student, { programId: program.id, startOn: `${ym}-01` })).status).toBe(201)
    expect((await linesOf(student)).filter(line => !line.voided).map(line => line.key).sort()).toEqual([ym, ym, 'once', 'once', 'once'])
  })

  it('is not warned about voided invoices, and is about every month a longer period covers and an instalment plan', async () => {
    const { a, student, ym } = await setup()
    const program = await newProgram(a, 'Semester', [
      { name: 'Semester', planType: 'recurring', params: { interval: 6, dueDay: 20 }, amount: 900000 }, { name: 'Paket', planType: 'installment', params: { dp: 100000, count: 3, dueDay: 25 }, amount: 700000 },
    ])
    const first = await enrollIn(a, student, program.id, { startOn: `${ym}-01` })
    await a.post(`/api/bimbel/enrollments/${first}/stop`, { status: 'selesai' })
    const items = Object.values(program.items).map(id => ({ id: id! }))
    const warned = async (month: string) => billedAgain(items, `${month}-01`, await billedOf(a, student)).map(line => line.description.split(/[ ,]/)[0])
    expect(await warned(addMonths(ym, 5))).toEqual(expect.arrayContaining(['Semester', 'Paket']))
    expect(await warned(addMonths(ym, 6))).toEqual(['Paket'])
    for (const invoice of new Set((await linesOf(student)).map(line => line.invoice))) {
      expect((await a.post(`/api/bimbel/invoices/${invoice}/void`, { reason: 'Salah' })).status).toBe(200)
    }
    expect(await warned(ym)).toEqual([])
  })
})

describe('TC-20: prices stay until they are applied', () => {
  it('leaves enrollments alone, offers the difference, and applies it to the picked ones from a month on', async () => {
    const { a, branch, student, ym } = await setup()
    const other = await newStudent(a, branch, { name: 'Ani' })
    const program = await newProgram(a, 'Bulanan', [spp])
    for (const id of [student, other.id]) await enrollIn(a, id, program.id, { startOn: `${ym}-01` })
    const [m1, m2, m3, m4] = [1, 2, 3, 4].map(i => addMonths(ym, i)) as [string, string, string, string]
    expect((await newPrice(a, program.items.SPP!, 250000, m2)).status).toBe(201)
    await a.put(`/api/bimbel/students/${student}`, { name: 'Budi Santoso', birthDate: '2015-04-12', parentName: 'Ibu', parentPhone: '081234567890', grade: 4 })

    const offered = async (month: string) => (await json<PriceOffers>(await a.get(`/api/bimbel/price-offers?bulan=${month}`))).items
    expect(await offered(m1)).toEqual([])
    const list = await offered(m2)
    expect(list.map(row => [row.studentName, row.oldAmount, row.newAmount])).toEqual([['Ani', 200000, 250000], ['Budi Santoso', 200000, 250000]])
    const fee = list.find(row => row.studentId === student)!.feeId
    const apply = (month: string, feeIds: number[]) => a.post('/api/bimbel/price-offers', { month, feeIds })
    expect(await json(await apply(m2, [fee]))).toEqual({ applied: 1, skipped: 0 })
    expect(await json(await apply(m2, [fee]))).toEqual({ applied: 0, skipped: 1 })
    expect((await offered(m2)).map(row => row.studentName)).toEqual(['Ani'])
    await run(m1) // issued after the change, for a month before it
    // A later change makes the first one the base price.
    await newPrice(a, program.items.SPP!, 300000, m4)
    expect(await json(await apply(m4, [fee]))).toEqual({ applied: 1, skipped: 0 })
    for (const month of [m4, m3, m2, m1]) await run(month)
    const amounts = async (id: number) => Object.fromEntries((await linesOf(id)).map(line => [line.key, line.amount]))
    expect(await amounts(student)).toEqual({ [ym]: 200000, [m1]: 200000, [m2]: 250000, [m3]: 250000, [m4]: 300000 })
    expect(await amounts(other.id)).toEqual({ [ym]: 200000, [m1]: 200000, [m2]: 200000, [m3]: 200000, [m4]: 200000 })
    expect(await withSql(sql => sql.exec("SELECT json_extract(detail, '$.from') AS month, json_extract(detail, '$.old') AS old, json_extract(detail, '$.new') AS new FROM bimbel_audit WHERE action = 'Harga baru diterapkan' ORDER BY id").toArray())).toEqual([
      { month: m2, old: 200000, new: 250000 }, { month: m4, old: 250000, new: 300000 },
    ])
  })

  it('reports a fee without a price, and bills it once there is one', async () => {
    const { a, student, ym } = await setup()
    const program = await newProgram(a, 'Baru', [{ ...spp, validFrom: `${addMonths(ym, 1)}-01` }, { name: 'Modul', planType: 'one_time', amount: 50000, validFrom: `${addMonths(ym, 1)}-01` }])
    expect(await json(await enroll(a, student, { programId: program.id }))).toMatchObject({ invoices: 0, notices: ['Harga belum diatur untuk SPP, Modul, jadi belum ditagih.'] })
    expect(await run(ym)).toEqual({ created: 0, existing: 0, noPrice: ['Budi Santoso'] })
    expect((await json<{ unpriced: unknown[] }>(await a.get('/api/bimbel/programs'))).unpriced).toEqual([
      { studentName: 'Budi Santoso', feeName: 'SPP', feeItemId: program.items.SPP, grade: 3 }, { studentName: 'Budi Santoso', feeName: 'Modul', feeItemId: program.items.Modul, grade: 3 },
    ])
    const next = addMonths(ym, 1)
    await run(next)
    expect((await linesOf(student)).map(line => [line.description, line.amount]).sort()).toEqual([['Modul', 50000], [`SPP ${monthLabel(next)}`, 200000]])
    expect((await json<{ unpriced: unknown[] }>(await a.get('/api/bimbel/programs'))).unpriced).toEqual([])
    // From now on it keeps this price.
    await newPrice(a, program.items.SPP!, 999000, addMonths(ym, 2))
    await run(addMonths(ym, 2))
    expect((await linesOf(student)).at(-1)).toMatchObject({ amount: 200000 })
  })
})
