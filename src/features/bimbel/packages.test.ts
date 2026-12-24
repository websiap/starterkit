import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EnrollResult, LessonDay, LessonSaved, Pack, ReceiptSummary, RefillOffer, RefillResult, StudentCard } from './contract'
import { recount } from './packages'
import { api, done, enrollIn, linesOf, newBranch, newPrice, newProgram, newStaff, newStudent, newTeacher, paid, pay, refused, run, setRules, teacherSession, travel, withSql, type Api } from './test-support'
import { addDays } from './time'

// Session packages (SPEC 6.15, 6.8). `done` checks the whole database after every write (`sessionProblems`), so a test only
// says what should be left. Lessons are worked out from what is recorded: nothing here depends on the order of entry.

afterEach(() => vi.useRealTimers())

const URL = '/api/bimbel/student-attendance'
const PRICE = 400_000
const HOUR = 15 * 60

/** A program with a package of 4 sessions that lasts 30 days (`alpa` takes one too), on 1 March 2027. */
async function setup() {
  const a = await api()
  await travel('2027-03-01T09:00')
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Privat', [
    { name: 'Pendaftaran', planType: 'one_time', amount: 50_000 },
    { name: 'Paket 4 sesi', planType: 'credit', params: { sessions: 4, expiresDays: 30, absentUses: true }, amount: PRICE },
  ])
  const student = await newStudent(a, branch, { name: 'Ani' })
  const enroll = (over: Record<string, unknown> = {}, id = student.id) => done<EnrollResult>(a.post(`/api/bimbel/students/${id}/enrollments`, { programId: program.id, payNow: true, method: 'tunai', ...over }))
  return { a, branch, program, student, enroll }
}
const lesson = (a: Api, enrollmentId: number, date: string, status = 'hadir', over: Record<string, unknown> = {}, cookie = a.admin) =>
  a.post(URL, { enrollmentId, date, startMin: HOUR, status, ...over }, cookie)
const attend = async (a: Api, enrollmentId: number, ...dates: string[]) => { for (const date of dates) await done(lesson(a, enrollmentId, date)) }
const packOf = async (a: Api, studentId: number, enrollmentId: number) => (await done<StudentCard>(a.get(`/api/bimbel/students/${studentId}/card`))).enrollments.find(item => item.id === enrollmentId)!.pack as Pack
const refillUrl = (id: number) => `/api/bimbel/enrollments/${id}/refill`
const offerOf = (a: Api, id: number) => done<RefillOffer>(a.get(refillUrl(id)))
const refill = async (a: Api, id: number) => done<RefillResult>(a.post(refillUrl(id), { number: (await offerOf(a, id)).number }))
/** Orders the next package and pays it. */
async function topUp(a: Api, studentId: number, id: number) {
  const { invoiceId, owed } = await refill(a, id)
  return { invoiceId, receipt: owed ? await done<ReceiptSummary>(pay(a, studentId, [[invoiceId, owed]])) : null }
}
/** Which package covers each lesson: `2027-03-03: 1`, or `hutang`, or `-`. */
const covered = (enrollmentId: number) => withSql(sql => sql.exec<{ date: string; key: string | null; owed: number }>(`SELECT a.date, l.period_key AS key, a.owed FROM bimbel_student_attendance a
  LEFT JOIN bimbel_session_lots t ON t.id = a.lot_id LEFT JOIN bimbel_invoice_lines l ON l.id = t.line_id WHERE a.enrollment_id = ? ORDER BY a.date, a.start_min`, enrollmentId).toArray().map(row => `${row.date.slice(5)}: ${row.owed ? 'hutang' : row.key?.slice(6) ?? '-'}`))
const lots = (enrollmentId: number) => withSql(sql => sql.exec<{ granted: string; expires: string | null; free: number }>('SELECT granted_on AS granted, expires_on AS expires, free FROM bimbel_session_lots WHERE enrollment_id = ? ORDER BY id', enrollmentId).toArray())

describe('the first package', () => {
  it('is paid at registration on the same receipt, and grants its sessions with their expiry', async () => {
    const { a, student, enroll } = await setup()
    const { id, receipt } = await enroll()
    expect(receipt).toMatchObject({ amount: 50_000 + PRICE })
    expect((await linesOf(student.id)).map(line => [line.key, line.owed, line.description])).toEqual([['once', 0, 'Pendaftaran'], ['topup-1', 0, 'Paket 4 sesi']])
    expect(await lots(id)).toEqual([{ granted: '2027-03-01', expires: '2027-03-31', free: 4 }])
    expect(await packOf(a, student.id, id)).toEqual({ left: 4, until: '2027-03-31', debt: 0, unpaid: false, refill: true })
  })

  it('grants nothing while it is not paid, nor after a part payment; paying it covers the lessons owed', async () => {
    const { a, student, enroll } = await setup()
    const { id } = await enroll({ payNow: false })
    await attend(a, id, '2027-03-01')
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 0, debt: 1, unpaid: true })
    const invoice = (await linesOf(student.id))[0]!.invoice
    // The registration fee fills first, then the package: one rupiah short.
    await done(pay(a, student.id, [[invoice, 50_000 + PRICE - 1]]))
    expect([await covered(id), await lots(id)]).toEqual([['03-01: hutang'], []])
    await done(pay(a, student.id, [[invoice, 1]]))
    expect([await covered(id), await packOf(a, student.id, id)]).toMatchObject([['03-01: 1'], { left: 3, debt: 0, unpaid: false }])
  })

  it('is filled before a monthly fee on the same invoice, also when its transfer is verified later', async () => {
    const { a, branch, student } = await setup()
    await setRules(a, { verifyTransfers: true })
    const both = await newProgram(a, 'Gabungan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: null }, amount: 250_000 }, { name: 'Paket', planType: 'credit', params: { sessions: 8 }, amount: PRICE }], branch)
    const { id, receipt } = await done<EnrollResult>(a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: both.id, payNow: true, method: 'transfer' }))
    expect(receipt).toMatchObject({ number: null, amount: PRICE })
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 0, unpaid: true })
    await done(a.post(`/api/bimbel/transfers/${receipt!.id}/verify`, {}))
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 8, until: null, unpaid: false })
    expect((await linesOf(student.id)).map(line => line.owed)).toEqual([250_000, 250_000]) // one invoice; its SPP is open
  })

  it('an enrollment takes one package; a run never sells another; one without a price is billed by the first run that finds one', async () => {
    const { a, branch, program, student, enroll } = await setup()
    const items = (body: Record<string, unknown>) => a.post(`/api/bimbel/programs/${program.id}/items`, { name: 'Paket 8 sesi', category: 'Paket', planType: 'credit', params: { sessions: 8 }, amount: 700_000, ...body })
    await refused(() => items({}), 409, 'Program ini sudah punya paket sesi yang wajib. Jadikan salah satunya pilihan.')
    await refused(() => items({ required: false, params: { sessions: 0 } }), 400, 'Jumlah sesi harus 1 sampai 200.')
    await refused(() => items({ required: false, params: { sessions: 8, expiresDays: 0 } }), 400, 'Masa berlaku harus 1 sampai 3650 hari, atau kosong untuk tanpa batas.')
    const big = await done<{ id: number }>(items({ required: false }))
    await refused(() => a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: program.id, items: [big.id] }), 400, 'Pilih satu paket sesi saja.')
    await enroll()
    for (const month of ['2027-03', '2027-04']) expect((await run(month)).created).toBe(0)

    const later = await newProgram(a, 'Nanti', [{ name: 'Paket nanti', planType: 'credit', params: { sessions: 2 }, amount: 90_000, validFrom: '2027-05-01' }], branch)
    const id = await enrollIn(a, student.id, later.id)
    await refused(() => a.get(refillUrl(id)), 409, 'Harga paket belum diatur.')
    expect(await run('2027-03')).toMatchObject({ created: 0, noPrice: ['Ani'] })
    await newPrice(a, later.items['Paket nanti']!, 100_000, '2027-03')
    expect([(await run('2027-03')).created, (await run('2027-03')).created]).toEqual([1, 0])
    expect((await linesOf(student.id)).at(-1)).toMatchObject({ key: 'topup-1', amount: 100_000 })
  })
})

describe('TC-38: sessions expire per lot', () => {
  it('uses the lot that expires first, keeps an old lot for lessons of its days, and counts nothing that expired', async () => {
    const { a, student, enroll } = await setup()
    const { id } = await enroll()
    await travel('2027-03-29T18:00')
    await attend(a, id, '2027-03-08', '2027-03-15')
    await topUp(a, student.id, id)
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 6, until: '2027-03-31' })
    await travel('2027-04-05T18:00')
    // Two were left in the first package, which has expired: 4 remain, not 6.
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 4, until: '2027-04-28', debt: 0 })
    await attend(a, id, '2027-04-05')
    // Entered later, but held before the expiry: the old package still covers it.
    await attend(a, id, '2027-03-31', '2027-03-22', '2027-03-23')
    expect(await covered(id)).toEqual(['03-08: 1', '03-15: 1', '03-22: 1', '03-23: 1', '03-31: 2', '04-05: 2'])
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 2 })
  })

  it('gives the same result whatever the order of entry', async () => {
    const { a, branch, enroll } = await setup()
    const dates = ['2027-03-03', '2027-03-10', '2027-03-17', '2027-03-24', '2027-03-30', '2027-04-02', '2027-04-07', '2027-04-14', '2027-04-21']
    const results: unknown[] = []
    for (const [name, order] of [['Beni', dates], ['Citra', [...dates].reverse()], ['Dodi', [4, 0, 8, 2, 6, 1, 7, 3, 5].map(i => dates[i]!)]] as const) {
      await travel('2027-03-01T09:00')
      const other = await newStudent(a, branch, { name }), { id } = await enroll({}, other.id)
      await travel('2027-03-20T09:00')
      await topUp(a, other.id, id)
      await travel('2027-04-21T18:00')
      await attend(a, id, ...order)
      results.push([await covered(id), await packOf(a, other.id, id)])
    }
    expect(results[1]).toEqual(results[0])
    expect(results[2]).toEqual(results[0])
    // Eight sessions for nine lessons; the last one is after both packages expired, and is the one that is owed.
    expect(results[0]).toEqual([['03-03: 1', '03-10: 1', '03-17: 1', '03-24: 1', '03-30: 2', '04-02: 2', '04-07: 2', '04-14: 2', '04-21: hutang'], expect.objectContaining({ left: 0, debt: 1 })])
  })

  it('izin takes none, alpa only when the package says so; a change, a deletion and a move give the session back', async () => {
    const { a, branch, student, enroll } = await setup()
    const { id } = await enroll()
    const kind = await newProgram(a, 'Ringan', [{ name: 'Paket 2', planType: 'credit', params: { sessions: 2 }, amount: 100_000 }], branch)
    const other = await done<EnrollResult>(a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: kind.id, payNow: true }))
    const left = async () => [(await packOf(a, student.id, id)).left, (await packOf(a, student.id, other.id)).left]
    const saved = await done<LessonSaved>(lesson(a, id, '2027-03-01', 'alpa'))
    expect(saved.rows[0]!.lesson).toMatchObject({ effect: 'paket' })
    await done(lesson(a, other.id, '2027-03-01', 'alpa', { startMin: HOUR + 60 }))
    expect(await left()).toEqual([3, 2])
    await done(lesson(a, id, '2027-03-01', 'izin'))
    expect(await left()).toEqual([4, 2])
    await done(lesson(a, id, '2027-03-01', 'hadir'))
    const record = `${URL}/${saved.rows[0]!.lesson!.id}`
    await done(a.patch(record, { enrollmentId: other.id }))
    expect(await left()).toEqual([4, 1])
    await done(a.del(record))
    expect(await left()).toEqual([4, 2])
  })

  it('a leave moves the expiry by its days, from the grant for a package paid during it; until the return it counts as before', async () => {
    const { a, student, enroll } = await setup()
    const { id } = await enroll()
    await travel('2027-03-20T09:00')
    await done(a.post(`/api/bimbel/enrollments/${id}/leave`, { date: '2027-03-22' }))
    await travel('2027-04-05T09:00')
    await topUp(a, student.id, id)
    // The first package passed its day, but the student is on leave since before: its sessions are not lost.
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 8 })
    await travel('2027-04-11T09:00')
    await done(a.post(`/api/bimbel/enrollments/${id}/return`, { date: '2027-04-11' }))
    // 22 March to 10 April is 20 days; from 5 April on, 6.
    expect(await lots(id)).toEqual([{ granted: '2027-03-01', expires: '2027-04-20', free: 4 }, { granted: '2027-04-05', expires: '2027-05-11', free: 4 }])

    // A lot that had expired before the leave stays expired, and one granted after it is not moved.
    await travel('2027-04-25T09:00')
    await done(a.post(`/api/bimbel/enrollments/${id}/leave`, { date: '2027-04-21' }))
    await travel('2027-04-30T09:00')
    await topUp(a, student.id, id)
    await done(a.post(`/api/bimbel/enrollments/${id}/return`, { date: '2027-04-26' }))
    expect((await lots(id)).map(lot => lot.expires)).toEqual(['2027-04-20', '2027-05-16', '2027-05-30'])
  })

  it('a leave of the whole student does the same, and a debt can be paid by the sessions it saves', async () => {
    const { a, student, enroll } = await setup()
    const { id } = await enroll()
    await travel('2027-04-02T18:00')
    await attend(a, id, '2027-04-02')
    expect(await covered(id)).toEqual(['04-02: hutang'])
    // The leave was forgotten: 8 to 12 March, recorded afterwards.
    await done(a.post(`/api/bimbel/students/${student.id}/status`, { status: 'cuti', date: '2027-03-08' }))
    await done(a.post(`/api/bimbel/students/${student.id}/status`, { status: 'aktif', date: '2027-03-13' }))
    expect([await covered(id), await packOf(a, student.id, id)]).toMatchObject([['04-02: 1'], { left: 3, until: '2027-04-05', debt: 0 }])
  })
})

describe('TC-39: a package that is no longer paid', () => {
  /** Package 1 paid alone, with `used` lessons. */
  async function used(count: number) {
    const world = await setup()
    const { a, student } = world
    const { id, receipt } = await world.enroll()
    await travel('2027-03-10T18:00')
    const dates = Array.from({ length: count }, (_, i) => addDays('2027-03-02', i))
    await attend(a, id, ...dates)
    const line = await withSql(sql => sql.exec<{ id: number; invoice: number }>("SELECT id, invoice_id AS invoice FROM bimbel_invoice_lines WHERE period_key = 'topup-1'").one())
    return { ...world, id, receipt: receipt!, line, pack: () => packOf(a, student.id, id), voidIt: () => a.post(`/api/bimbel/receipts/${receipt!.id}/void`, { reason: 'Salah catat' }) }
  }

  it('unused: the lot goes with the receipt, and paying again grants it once', async () => {
    const { a, student, id, line, pack, voidIt } = await used(0)
    await done(voidIt())
    expect([await pack(), await lots(id)]).toMatchObject([{ left: 0, debt: 0, unpaid: true }, []])
    await done(pay(a, student.id, [[line.invoice, 50_000 + PRICE]]))
    // The new grant counts from the day it is paid again.
    expect(await lots(id)).toEqual([{ granted: '2027-03-10', expires: '2027-04-09', free: 4 }])
  })

  it('used: it is voided too, its lessons become a debt, no refill until it is paid, and paying covers them again', async () => {
    const { a, student, id, line, pack, voidIt } = await used(3)
    await done(voidIt())
    expect([await covered(id), await pack()]).toMatchObject([['03-02: hutang', '03-03: hutang', '03-04: hutang'], { left: 0, debt: 3, unpaid: true }])
    expect((await offerOf(a, id)).unpaid).toBe(line.invoice)
    await refused(() => a.post(refillUrl(id), { number: 2 }), 409, 'Masih ada paket yang belum dibayar.')
    await done(pay(a, student.id, [[line.invoice, 50_000 + PRICE]]))
    expect([await covered(id), await pack()]).toMatchObject([['03-02: 1', '03-03: 1', '03-04: 1'], { left: 1, debt: 0 }])
  })

  it('free sessions of another package cover them first', async () => {
    const { a, student, id, pack, voidIt } = await used(3)
    await topUp(a, student.id, id)
    await attend(a, id, '2027-03-08', '2027-03-09')
    expect(await pack()).toMatchObject({ left: 3 })
    await done(voidIt())
    // Five lessons, four sessions in package 2: the latest one is owed.
    expect(await covered(id)).toEqual(['03-02: 2', '03-03: 2', '03-04: 2', '03-08: 2', '03-09: hutang'])
  })

  it('the same for undoing a use of the balance, by hand or automatic', async () => {
    const { a, student, id, pack } = await used(4)
    await done(pay(a, student.id, [], { received: 2 * PRICE, toBalance: true }))
    const uses = () => withSql(sql => sql.exec<{ id: number }>("SELECT id FROM bimbel_balance WHERE kind = 'pakai' ORDER BY id DESC LIMIT 1").one().id)
    await attend(a, id, '2027-03-08')
    // Paid from the balance the moment it is ordered.
    expect(await topUp(a, student.id, id)).toMatchObject({ receipt: null })
    expect(await pack()).toMatchObject({ left: 3, debt: 0, unpaid: false })
    await done(a.post(`/api/bimbel/balance/${await uses()}/undo`, { reason: 'Salah' }))
    expect(await pack()).toMatchObject({ left: 0, debt: 1, unpaid: true })
    const invoice = (await linesOf(student.id)).find(line => line.key === 'topup-2')!.invoice
    await done(a.post(`/api/bimbel/students/${student.id}/use-balance`, { invoices: [{ invoiceId: invoice, amount: PRICE - 1 }] }))
    expect(await pack()).toMatchObject({ left: 0, debt: 1 })
    await done(a.post(`/api/bimbel/students/${student.id}/use-balance`, { invoices: [{ invoiceId: invoice, amount: 1 }] }))
    expect(await pack()).toMatchObject({ left: 3, debt: 0 })
  })

  it('a credit note can settle a package, and voiding the note takes the sessions away', async () => {
    const { a, student, id, pack } = await used(4)
    await attend(a, id, '2027-03-08')
    const { invoiceId } = await refill(a, id)
    await done(pay(a, student.id, [[invoiceId, PRICE - 50_000]]))
    const line = await withSql(sql => sql.exec<{ id: number }>("SELECT id FROM bimbel_invoice_lines WHERE period_key = 'topup-2'").one().id)
    const note = await done<{ id: number }>(a.post(`/api/bimbel/invoice-lines/${line}/credit-notes`, { amount: 50_000, reason: 'Potongan' }))
    expect(await pack()).toMatchObject({ left: 3, debt: 0 })
    await done(a.post(`/api/bimbel/credit-notes/${note.id}/void`, { reason: 'Salah' }))
    expect(await pack()).toMatchObject({ left: 0, debt: 1, unpaid: true })
  })

  it('a package of Rp 0 by discount counts at once, and voiding its invoice makes its lessons a debt; the number is not reused', async () => {
    const { a, student, id, pack } = await used(4)
    const { id: discountId } = await done<{ id: number }>(a.post('/api/bimbel/discounts', { name: 'Beasiswa', kind: 'percent', value: 100 }))
    const fee = await withSql(sql => sql.exec<{ id: number }>("SELECT id FROM bimbel_enrollment_fees WHERE plan_type = 'credit'").one().id)
    await done(a.post(`/api/bimbel/enrollment-fees/${fee}/discounts`, { discountId, from: '2027-03' }))
    await attend(a, id, '2027-03-08')
    expect(await offerOf(a, id)).toMatchObject({ number: 2, amount: 0, debt: 1 })
    const { invoiceId, owed } = await refill(a, id)
    expect([owed, await pack()]).toMatchObject([0, { left: 3, debt: 0, unpaid: false }])
    await done(a.post(`/api/bimbel/invoices/${invoiceId}/void`, { reason: 'Salah', again: true }))
    expect(await pack()).toMatchObject({ left: 0, debt: 1, unpaid: false })
    expect(await offerOf(a, id)).toMatchObject({ number: 3, description: 'Paket 4 sesi, ke-3' })
    expect((await run('2027-03')).created).toBe(0)
  })

  it('a late fee has nothing to do with it: paying the fee alone grants nothing, paying the package alone does', async () => {
    const { a, student, id, pack } = await used(0)
    await setRules(a, { lateFee: 10_000, graceDays: 0 })
    const { invoiceId } = await refill(a, id)
    await travel('2027-03-12T09:00')
    const { issueLateFees } = await import('./latefees')
    expect(await withSql(issueLateFees)).toBe(1)
    const fee = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_invoices WHERE late_of = ?', invoiceId).one().id)
    await done(pay(a, student.id, [[fee, 10_000]]))
    expect(await pack()).toMatchObject({ left: 4, unpaid: true })
    await done(pay(a, student.id, [[invoiceId, PRICE]]))
    expect(await pack()).toMatchObject({ left: 8, unpaid: false })
  })
})

describe('TC-43: session debt', () => {
  it('a lesson without a session is saved; the next package pays the oldest first, and what is too much stays owed', async () => {
    const { a, student, enroll } = await setup()
    const { id } = await enroll()
    await travel('2027-03-20T18:00')
    const dates = Array.from({ length: 9 }, (_, i) => addDays('2027-03-02', i))
    await attend(a, id, ...dates)
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 0, debt: 5 })
    expect(await offerOf(a, id)).toMatchObject({ sessions: 4, debt: 5, left: 0 })
    const { invoiceId } = await refill(a, id)
    // Ordered and not paid pays nothing yet.
    expect(await packOf(a, student.id, id)).toMatchObject({ debt: 5, unpaid: true })
    await done(pay(a, student.id, [[invoiceId, PRICE]]))
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 0, debt: 1 })
    expect((await covered(id)).slice(-2)).toEqual(['03-09: 2', '03-10: hutang'])
    // Undoing a covered lesson pays the debt.
    await done(lesson(a, id, '2027-03-03', 'izin'))
    expect(await packOf(a, student.id, id)).toMatchObject({ left: 0, debt: 0 })
  })

  it('2 owed and a package of 8 leaves 6; the debt never moves to another enrollment', async () => {
    const { a, branch, student } = await setup()
    const big = await newProgram(a, 'Besar', [{ name: 'Paket 8', planType: 'credit', params: { sessions: 8 }, amount: PRICE }], branch)
    const first = await enrollIn(a, student.id, big.id)
    await attend(a, first, '2027-03-01')
    await done(lesson(a, first, '2027-03-01', 'hadir', { startMin: HOUR + 60 }))
    await done(a.post(`/api/bimbel/enrollments/${first}/stop`, { status: 'berhenti' }))
    const second = await enrollIn(a, student.id, big.id)
    const invoices = (await linesOf(student.id)).map(line => line.invoice)
    await paid(a, student.id, [[invoices[1]!, PRICE]])
    expect([await packOf(a, student.id, first), await packOf(a, student.id, second)]).toMatchObject([{ left: 0, debt: 2, unpaid: true, refill: false }, { left: 8, debt: 0 }])
    await paid(a, student.id, [[invoices[0]!, PRICE]])
    expect(await packOf(a, student.id, first)).toMatchObject({ left: 6, debt: 0 })
  })
})

describe('Isi ulang paket', () => {
  it('orders the same package once, whoever taps twice, and only for whom it may', async () => {
    const { a, branch, student, program, enroll } = await setup()
    const { id } = await enroll()
    const staff = await newStaff(a, 'admin-sby', branch), stranger = await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))
    const teacher = await newTeacher(a, [branch]), guru = await teacherSession(a, teacher.id, 'bu-sari')
    await done(a.put(`/api/bimbel/students/${student.id}/teacher`, { teacherId: teacher.id }))
    // A new price of the list does not change what was agreed.
    await newPrice(a, program.items['Paket 4 sesi']!, 999_000, '2027-02')
    for (const send of [() => a.get(refillUrl(id), stranger), () => a.post(refillUrl(id), { number: 2 }, stranger)]) await refused(send, 404, 'Paket sesi tidak ditemukan.')
    for (const send of [() => a.get(refillUrl(id), guru), () => a.post(refillUrl(id), { number: 2 }, guru)]) await refused(send, 403, 'Anda tidak punya akses ke halaman ini.')
    await refused(() => a.post(refillUrl(id), {}, staff), 409, 'Paket ini sudah dipesan. Muat ulang halaman.')
    expect(await done(a.get(refillUrl(id), staff))).toEqual({ number: 2, studentId: student.id, studentName: 'Ani', parentName: 'Ibu Santoso', programName: 'Privat', description: 'Paket 4 sesi, ke-2', amount: PRICE, sessions: 4, expiresDays: 30, left: 4, debt: 0, unpaid: null })

    const answers = await Promise.all([a.post(refillUrl(id), { number: 2 }, staff), a.post(refillUrl(id), { number: 2 })])
    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409])
    const invoice = (await linesOf(student.id)).filter(line => line.key === 'topup-2')
    expect(invoice).toMatchObject([{ owed: PRICE, dueOn: '2027-03-01' }])
    await done(pay(a, student.id, [[invoice[0]!.invoice, PRICE]]))
    // Sent once more after it was paid: still the same package.
    await refused(() => a.post(refillUrl(id), { number: 2 }), 409, 'Paket ini sudah dipesan. Muat ulang halaman.')
    await done(a.post(`/api/bimbel/enrollments/${id}/stop`, { status: 'selesai' }))
    await refused(() => a.post(refillUrl(id), { number: 3 }), 409, 'Program ini sudah berakhir.')
  })

  it('a teacher sees sessions, and neither an amount nor what is not paid', async () => {
    const { a, branch, student, enroll } = await setup()
    const { id } = await enroll({ payNow: false })
    const teacher = await newTeacher(a, [branch]), guru = await teacherSession(a, teacher.id, 'bu-sari')
    await done(a.put(`/api/bimbel/students/${student.id}/teacher`, { teacherId: teacher.id }))
    const answer = await done<LessonSaved>(lesson(a, id, '2027-03-01', 'hadir', {}, guru))
    expect(answer.rows[0]).toMatchObject({ lesson: { effect: 'hutang' }, programs: [{ pack: { left: 0, until: null, debt: 1, unpaid: false, refill: false } }] })
    const day = await done<LessonDay>(a.get(`${URL}?tanggal=2027-03-01`, guru)), pick = await done(a.get(`${URL}/students?tanggal=2027-03-01`, guru))
    for (const body of [answer, day, pick]) expect(JSON.stringify(body)).not.toMatch(/400|50000|amount|owed|price|invoice/i)
    expect((await done<LessonDay>(a.get(`${URL}?tanggal=2027-03-01`))).rows[0]!.programs[0]!.pack).toMatchObject({ unpaid: true, refill: true })
  })
})

it('any mix of payments, voids, balance, credit notes, leaves and lessons leaves money and sessions sound, and counting again changes nothing', async () => {
  const { a, student, enroll } = await setup()
  await setRules(a, { autoApplyBalance: true })
  const { id } = await enroll({ payNow: false })
  // A fixed sequence of random numbers, so a failure can be repeated.
  let seed = 20261224
  const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % below }
  const rows = <T extends Record<string, SqlStorageValue>>(query: string) => withSql(sql => sql.exec<T>(query).toArray())
  const pick = <T>(items: T[]): T | undefined => items[random(items.length || 1)]
  let today = '2027-03-01', onLeave = false
  const tried: Record<string, [ok: number, refused: number]> = {}
  const steps: Record<string, () => Promise<Response | null>> = {
    lesson: async () => lesson(a, id, addDays(today, -random(12)), ['hadir', 'hadir', 'alpa', 'izin'][random(4)], { startMin: HOUR + 60 * random(2) }),
    deletion: async () => { const row = pick(await rows<{ id: number }>('SELECT id FROM bimbel_student_attendance')); return row ? a.del(`${URL}/${row.id}`) : null },
    refill: async () => a.post(refillUrl(id), { number: (await (await a.get(refillUrl(id))).json<RefillOffer>()).number }),
    payment: async () => { const row = pick(await rows<{ id: number; owed: number }>('SELECT id, owed FROM bimbel_invoices WHERE owed > 0')); return row ? pay(a, student.id, [[row.id, random(3) ? row.owed : 1 + random(row.owed)]], random(3) ? {} : { received: row.owed + 100_000 * random(5), toBalance: true }) : null },
    voided: async () => { const row = pick(await rows<{ id: number }>('SELECT id FROM bimbel_payments WHERE voided_at IS NULL')); return row ? a.post(`/api/bimbel/receipts/${row.id}/void`, { reason: 'acak' }) : null },
    use: async () => { const row = pick(await rows<{ id: number; owed: number }>('SELECT id, owed FROM bimbel_invoices WHERE owed > 0')); const [{ balance }] = await rows<{ balance: number }>('SELECT coalesce(sum(delta), 0) AS balance FROM bimbel_balance') as [{ balance: number }]; return row && balance ? a.post(`/api/bimbel/students/${student.id}/use-balance`, { invoices: [{ invoiceId: row.id, amount: Math.min(balance, row.owed) }] }) : null },
    undo: async () => { const row = pick(await rows<{ id: number }>("SELECT id FROM bimbel_balance WHERE kind = 'pakai'")); return row ? a.post(`/api/bimbel/balance/${row.id}/undo`, { reason: 'acak' }) : null },
    note: async () => { const row = pick(await rows<{ id: number; amount: number }>('SELECT l.id, l.amount FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id WHERE x.voided_at IS NULL')); return row ? a.post(`/api/bimbel/invoice-lines/${row.id}/credit-notes`, { amount: 1 + random(row.amount), reason: 'acak' }) : null },
    noteVoided: async () => { const row = pick(await rows<{ id: number }>('SELECT id FROM bimbel_credit_notes WHERE voided_at IS NULL')); return row ? a.post(`/api/bimbel/credit-notes/${row.id}/void`, { reason: 'acak' }) : null },
    invoiceVoided: async () => { const row = pick(await rows<{ id: number }>(`SELECT id FROM bimbel_invoices WHERE voided_at IS NULL ${random(4) ? 'AND owed = total' : ''}`)); return row ? a.post(`/api/bimbel/invoices/${row.id}/void`, { reason: 'acak', again: random(2) === 1 }) : null },
    leave: async () => { if (!onLeave && random(2)) return null; const response = await a.post(`/api/bimbel/enrollments/${id}/${onLeave ? 'return' : 'leave'}`, { date: onLeave ? today : addDays(today, -random(4)) }); if (response.ok) onLeave = !onLeave; return response },
    day: async () => { today = addDays(today, 1 + random(9)); await travel(`${today}T20:00`); return null },
  }
  const order = ['lesson', 'lesson', 'lesson', 'lesson', 'deletion', 'refill', 'refill', 'payment', 'payment', 'payment', 'voided', 'use', 'undo', 'note', 'noteVoided', 'invoiceVoided', 'leave', 'day', 'day']
  const seen = new Set<string>()
  for (let i = 0; i < 400; i++) {
    const name = order[random(order.length)]!, response = await steps[name]!()
    if (!response) continue
    const count = tried[name] ??= [0, 0]
    count[response.ok ? 0 : 1]++
    if (response.ok) await done(response) // checks everything
    else expect([400, 409], `${name}: ${await response.text()}`).toContain(response.status)
    const again = await withSql((sql) => {
      const state = () => JSON.stringify([sql.exec('SELECT * FROM bimbel_session_lots').toArray(), sql.exec('SELECT * FROM bimbel_student_attendance').toArray()])
      const before = state()
      recount(sql, id)
      return before === state()
    })
    expect(again, `counting again after ${name}, step ${i}`).toBe(true)
    const pack = await packOf(a, student.id, id)
    seen.add(pack.debt ? 'debt' : pack.left ? 'left' : 'none')
  }
  // The mix must have reached all of it, or it proves nothing.
  for (const name of new Set(order)) if (name !== 'day') expect(tried[name]?.[0], `${name}: ${JSON.stringify(tried)}`).toBeGreaterThan(1)
  expect([...seen].sort()).toEqual(['debt', 'left', 'none'])
}, 60_000)
