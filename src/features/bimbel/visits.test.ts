import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopNotices, type EnrollResult, type InvoiceDetail, type InvoiceRun, type LessonDay, type LessonSaved, type StopResult } from './contract'
import { alarmAt, api, done, enrollIn, linesOf, newBranch, newPrice, newProgram, newStaff, newStudent, newTeacher, pay, refused, teacherSession, travel, withSql, type Api } from './test-support'

// Fees per visit (SPEC 6.16). `done` checks after every write that each visit is on at most one line, and that a line
// asks for exactly the visits it marked (`visitProblems`).

afterEach(() => vi.useRealTimers())

const URL = '/api/bimbel/student-attendance'
const PRICE = 45_000

/** A program that asks Rp 45.000 per visit, due 7 days after it is issued, on 1 October 2026. */
async function setup(params: Record<string, unknown> = {}) {
  const a = await api()
  await travel('2026-10-01T09:00')
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Kelas harian', [{ name: 'Kunjungan', planType: 'usage', params: { dueAfterDays: 7, ...params }, amount: PRICE }], branch)
  const student = await newStudent(a, branch, { name: 'Nadia' })
  const id = await enrollIn(a, student.id, program.id)
  const lines = async () => (await linesOf(student.id)).map(line => [line.key, line.amount, line.description, line.voided])
  return { a, branch, program, student, id, lines }
}
const lesson = (a: Api, enrollmentId: number, date: string, status = 'hadir', over: Record<string, unknown> = {}, cookie = a.admin) => a.post(URL, { enrollmentId, date, startMin: 900, status, ...over }, cookie)
const attend = async (a: Api, enrollmentId: number, ...dates: string[]) => { for (const date of dates) await done(lesson(a, enrollmentId, date)) }
/** `Buat tagihan` for a month. */
const bill = (a: Api, month: string, cookie = a.admin) => done<InvoiceRun>(a.post('/api/bimbel/invoices/generate', { year: Number(month.slice(0, 4)), month: Number(month.slice(5)) }, cookie))
const voidLast = async (a: Api, studentId: number, again: boolean) => done(a.post(`/api/bimbel/invoices/${(await linesOf(studentId)).filter(line => !line.voided).at(-1)!.invoice}/void`, { reason: 'Salah', again }))

describe('TC-40: a visit is billed once', () => {
  it('nothing while the month runs; the run of the next month bills it, due 7 days later, and a second run nothing', async () => {
    const { a, student, id, lines } = await setup()
    expect(await lines()).toEqual([])
    await travel('2026-10-31T20:00')
    await attend(a, id, '2026-10-05', '2026-10-31')
    await done(lesson(a, id, '2026-10-12', 'izin'))
    await done(lesson(a, id, '2026-10-19', 'alpa'))
    expect((await bill(a, '2026-10')).created).toBe(0)
    await travel('2026-11-01T09:00')
    await attend(a, id, '2026-11-01')
    expect(await bill(a, '2026-11')).toMatchObject({ created: 1, noPrice: [] })
    expect(await linesOf(student.id)).toMatchObject([{ key: '2026-10', amount: 2 * PRICE, dueOn: '2026-11-08', description: 'Kunjungan: 2 kunjungan Oktober' }])
    expect(await withSql(sql => sql.exec('SELECT qty, unit_price, sessions FROM bimbel_invoice_lines').one())).toEqual({ qty: 2, unit_price: PRICE, sessions: null })
    for (const month of ['2026-11', '2026-10', '2026-11']) expect((await bill(a, month)).created).toBe(0)
    expect(await lines()).toHaveLength(1)
  })

  it('the automatic run does the same, and one right after it by hand bills nothing more', async () => {
    const { a, id, lines } = await setup()
    await done(a.put('/api/bimbel/billing', { autoBilling: true, billingDay: 3 }))
    await travel('2026-10-20T20:00')
    await attend(a, id, '2026-10-05', '2026-10-12')
    await alarmAt('2026-11-03T00:10')
    expect((await lines()).map(line => line[0])).toEqual(['2026-10'])
    expect((await bill(a, '2026-11')).created).toBe(0)
    await alarmAt('2026-12-03T00:10')
    expect(await lines()).toHaveLength(1)
  })

  it('entered late: the next run takes it, or the same month run again as #2, exactly once', async () => {
    const { a, id, lines } = await setup()
    await travel('2026-11-02T09:00')
    await attend(a, id, '2026-10-05')
    await bill(a, '2026-11')
    // Forgotten in October, and entered after October was billed.
    await attend(a, id, '2026-10-12')
    await bill(a, '2026-10')
    await attend(a, id, '2026-10-19', '2026-10-20')
    await bill(a, '2026-11')
    expect(await lines()).toEqual([
      ['2026-10', PRICE, 'Kunjungan: 1 kunjungan Oktober', 0], ['2026-10#2', PRICE, 'Kunjungan: 1 kunjungan Oktober', 0], ['2026-10#3', 2 * PRICE, 'Kunjungan: 2 kunjungan Oktober', 0],
    ])
    await travel('2026-12-01T09:00')
    await attend(a, id, '2026-11-03', '2026-11-04', '2026-10-26')
    await bill(a, '2026-12')
    expect((await lines()).at(-1)).toEqual(['2026-11', 3 * PRICE, 'Kunjungan: 2 kunjungan November, 1 kunjungan Oktober', 0])
    for (const month of ['2026-10', '2026-11', '2026-12']) expect((await bill(a, month)).created).toBe(0)
  })

  it('a closed month asked for alone takes nothing after it; a long backlog still fits its line', async () => {
    const { a, student, id, lines } = await setup()
    await travel('2027-02-02T09:00')
    await attend(a, id, '2026-10-05', '2026-10-06', '2026-11-05', '2026-12-05', '2027-01-05')
    await bill(a, '2026-10')
    expect(await lines()).toEqual([['2026-10', 2 * PRICE, 'Kunjungan: 2 kunjungan Oktober', 0]])
    await attend(a, id, '2026-10-07')
    await bill(a, '2027-02')
    expect((await lines()).at(-1)).toEqual(['2027-01', 4 * PRICE, 'Kunjungan: 1 kunjungan Januari, 1 kunjungan Desember 2026, 2 kunjungan sebelum Desember 2026', 0])
    expect((await linesOf(student.id)).length).toBe(2)
  })

  it('visits before a stop are billed after it, also for a student who left; not while archived, and a leave does not hide them', async () => {
    const { a, student, id, lines } = await setup()
    await travel('2026-10-20T20:00')
    await attend(a, id, '2026-10-05', '2026-10-12')
    const stopped = await done<StopResult>(a.post(`/api/bimbel/enrollments/${id}/stop`, { status: 'berhenti' }))
    expect(stopNotices(stopped)).toEqual([])
    await done(a.post(`/api/bimbel/students/${student.id}/status`, { status: 'keluar' }))
    await done(a.post(`/api/bimbel/students/${student.id}/archive`, { archived: true }))
    await travel('2026-11-02T09:00')
    expect((await bill(a, '2026-11')).created).toBe(0)
    await done(a.post(`/api/bimbel/students/${student.id}/archive`, { archived: false }))
    expect((await bill(a, '2026-11')).created).toBe(1)
    expect(await lines()).toEqual([['2026-10', 2 * PRICE, 'Kunjungan: 2 kunjungan Oktober', 0]])
  })

  it('coming back from a leave bills no visits by itself; the month run does', async () => {
    const { a, id, lines } = await setup()
    await travel('2026-10-20T20:00')
    await attend(a, id, '2026-10-05')
    await done(a.post(`/api/bimbel/enrollments/${id}/leave`, { date: '2026-10-21' }))
    await travel('2026-11-02T09:00')
    await done(a.post(`/api/bimbel/enrollments/${id}/return`, { date: '2026-11-02' }))
    expect(await lines()).toEqual([])
    await bill(a, '2026-11')
    expect(await lines()).toHaveLength(1)
  })
})

describe('TC-41: a billed visit is locked', () => {
  async function billed() {
    const world = await setup()
    const { a, student, id } = world
    await travel('2026-11-02T09:00')
    await attend(a, id, '2026-10-26', '2026-10-27')
    await bill(a, '2026-11')
    const record = await withSql(sql => sql.exec<{ id: number }>("SELECT id FROM bimbel_student_attendance WHERE date = '2026-10-27'").one().id)
    return { ...world, record: `${URL}/${record}`, number: (await linesOf(student.id))[0]!.number }
  }

  it('for everyone, until its invoice is voided with Boleh ditagih ulang; then it is billed again once', async () => {
    const { a, branch, student, id, lines, record, number } = await billed()
    const teacher = await newTeacher(a, [branch]), guru = await teacherSession(a, teacher.id, 'bu-sari'), staff = await newStaff(a, 'admin-sby', branch)
    await done(a.put(`/api/bimbel/students/${student.id}/teacher`, { teacherId: teacher.id }))
    const locked = `Kehadiran ini sudah ditagih di ${number}. Buat nota kredit untuk mengoreksinya.`
    for (const cookie of [a.admin, staff]) {
      await refused(() => a.del(record, cookie), 409, locked)
      await refused(() => a.patch(record, { note: 'x' }, cookie), 409, locked)
      await refused(() => lesson(a, id, '2026-10-27', 'izin', {}, cookie), 409, locked)
    }
    // No amount and no invoice number for the teacher.
    await refused(() => lesson(a, id, '2026-10-27', 'izin', {}, guru), 409, 'Kehadiran ini sudah ditagih. Hubungi Admin Cabang.')
    await refused(() => a.patch(record, { note: 'x' }, guru), 409, 'Kehadiran ini sudah ditagih. Hubungi Admin Cabang.')
    expect((await done<LessonDay>(a.get(`${URL}?tanggal=2026-10-27`, guru))).rows[0]!.lesson).toMatchObject({ effect: 'ditagih' })
    await voidLast(a, student.id, true)
    await done(lesson(a, id, '2026-10-27', 'izin', {}, guru))
    await bill(a, '2026-11')
    await bill(a, '2026-11')
    expect(await lines()).toEqual([['2026-10', 2 * PRICE, 'Kunjungan: 2 kunjungan Oktober', 1], ['2026-10', PRICE, 'Kunjungan: 1 kunjungan Oktober', 0]])
  })

  it('voided without it: never billed again and still locked; what is entered later is billed as #2', async () => {
    const { a, student, id, lines, record, number } = await billed()
    await voidLast(a, student.id, false)
    expect((await bill(a, '2026-11')).created).toBe(0)
    await refused(() => a.del(record), 409, `Kehadiran ini sudah ditagih di ${number}. Buat nota kredit untuk mengoreksinya.`)
    await attend(a, id, '2026-10-28')
    await bill(a, '2026-11')
    expect((await lines()).map(line => [line[0], line[1], line[3]])).toEqual([['2026-10', 2 * PRICE, 1], ['2026-10#2', PRICE, 0]])
    // The second one is released: its visit goes back to #2, the voided first one keeps its key.
    await voidLast(a, student.id, true)
    await attend(a, id, '2026-10-29')
    await bill(a, '2026-11')
    expect((await lines()).at(-1)).toEqual(['2026-10#2', 2 * PRICE, 'Kunjungan: 2 kunjungan Oktober', 0])
  })

  it('a credit note corrects it, and paying and voiding the receipt leave the visits billed', async () => {
    const { a, student } = await billed()
    const [line] = await linesOf(student.id)
    const { id: receipt } = await done<{ id: number }>(pay(a, student.id, [[line!.invoice, 2 * PRICE]]))
    await done(a.post(`/api/bimbel/receipts/${receipt}/void`, { reason: 'Salah' }))
    const detail = await done<InvoiceDetail>(a.get(`/api/bimbel/invoices/${line!.invoice}`))
    expect(detail.lines).toMatchObject([{ pack: null }])
    await done(a.post(`/api/bimbel/invoice-lines/${detail.lines[0]!.id}/credit-notes`, { amount: PRICE, reason: 'Salah catat' }))
    expect((await bill(a, '2026-11')).created).toBe(0)
  })
})

describe('the plan', () => {
  it('counts alpa only when it says so, and says what a record does; a teacher sees no amount', async () => {
    const { a, branch, student, id, lines } = await setup({ absentCounts: true })
    const teacher = await newTeacher(a, [branch]), guru = await teacherSession(a, teacher.id, 'bu-sari')
    await done(a.put(`/api/bimbel/students/${student.id}/teacher`, { teacherId: teacher.id }))
    const effect = async (status: string) => { const saved = await done<LessonSaved>(lesson(a, id, '2026-10-01', status, {}, guru)); expect(JSON.stringify(saved)).not.toMatch(/45|amount|price/i); return saved.rows[0]!.lesson!.effect }
    expect([await effect('izin'), await effect('hadir'), await effect('alpa')]).toEqual([null, 'kunjungan', 'kunjungan'])
    await travel('2026-11-02T09:00')
    await bill(a, '2026-11')
    expect(await lines()).toEqual([['2026-10', PRICE, 'Kunjungan: 1 kunjungan Oktober', 0]])
  })

  it('discounts: of the month of the visits; a percent on every line, a fixed one once a month', async () => {
    const { a, student, id } = await setup()
    const give = async (body: Record<string, unknown>, from: string) => {
      const { id: discountId } = await done<{ id: number }>(a.post('/api/bimbel/discounts', body))
      const fee = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_enrollment_fees').one().id)
      await done(a.post(`/api/bimbel/enrollment-fees/${fee}/discounts`, { discountId, from }))
    }
    await give({ name: 'Kakak adik', kind: 'percent', value: 10 }, '2026-10')
    await give({ name: 'Potongan', kind: 'fixed', value: 5_000 }, '2026-10')
    await give({ name: 'Mulai November', kind: 'percent', value: 50 }, '2026-11')
    await travel('2026-11-02T09:00')
    await attend(a, id, '2026-10-05', '2026-10-06')
    await bill(a, '2026-11')
    await attend(a, id, '2026-10-07')
    await bill(a, '2026-11')
    expect((await linesOf(student.id)).map(line => [line.key, line.amount])).toEqual([['2026-10', 90_000 - 9_000 - 5_000], ['2026-10#2', 45_000 - 4_500]])
  })

  it('without a price it is named and not billed, until there is one', async () => {
    const { a, branch, student } = await setup()
    const later = await newProgram(a, 'Nanti', [{ name: 'Datang', planType: 'usage', params: { dueAfterDays: 0 }, amount: 30_000, validFrom: '2027-01-01' }], branch)
    const { id, notices } = await done<EnrollResult>(a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: later.id }))
    expect(notices).toEqual(['Harga belum diatur untuk Datang, jadi belum ditagih.'])
    await travel('2026-11-02T09:00')
    expect(await bill(a, '2026-11')).toMatchObject({ noPrice: [] })
    await attend(a, id, '2026-10-05')
    expect(await bill(a, '2026-11')).toMatchObject({ created: 0, noPrice: ['Nadia'] })
    await newPrice(a, later.items.Datang!, 25_000, '2026-10')
    expect(await bill(a, '2026-11')).toMatchObject({ created: 1, noPrice: [] })
    expect((await linesOf(student.id)).map(line => [line.amount, line.dueOn])).toEqual([[25_000, '2026-11-02']])
  })

  it('an enrollment counts lessons one way: a package or per visit', async () => {
    const { a, branch, program, student } = await setup()
    const item = (over: Record<string, unknown>) => a.post(`/api/bimbel/programs/${program.id}/items`, { name: 'Paket', category: 'Paket', planType: 'credit', params: { sessions: 8 }, amount: 300_000, ...over })
    await refused(() => item({}), 409, 'Program ini sudah punya biaya per kedatangan yang wajib. Jadikan salah satunya pilihan.')
    await refused(() => item({ planType: 'usage', params: { dueAfterDays: 61 } }), 400, 'Jatuh tempo harus 0 sampai 60 hari setelah terbit.')
    const { id: pack } = await done<{ id: number }>(item({ required: false }))
    const other = await newStudent(a, branch, { name: 'Oki' })
    await refused(() => a.post(`/api/bimbel/students/${other.id}/enrollments`, { programId: program.id, items: [pack] }), 400, 'Pilih satu saja: paket sesi atau biaya per kedatangan.')
    // Two programs, one of each: a lesson moved between them follows the program it is in.
    const packs = await newProgram(a, 'Privat', [{ name: 'Paket 2', planType: 'credit', params: { sessions: 2 }, amount: 100_000 }], branch)
    const both = await done<EnrollResult>(a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: packs.id, payNow: true }))
    const saved = await done<LessonSaved>(lesson(a, both.id, '2026-10-01'))
    const visit = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_enrollments ORDER BY id LIMIT 1').one().id)
    const moved = await done<LessonSaved>(a.patch(`${URL}/${saved.rows[0]!.lesson!.id}`, { enrollmentId: visit }))
    expect([saved.rows[0]!.lesson!.effect, moved.rows[0]!.lesson!.effect]).toEqual(['paket', 'kunjungan'])
  })
})

it('any order of lessons, corrections, moves to a package, runs, voids and stops bills every visit exactly once', async () => {
  const { a, branch, student, id: first, program } = await setup({ absentCounts: true })
  const packs = await newProgram(a, 'Privat', [{ name: 'Paket 6', planType: 'credit', params: { sessions: 6, expiresDays: 60 }, amount: 300_000 }], branch)
  const pack = await enrollIn(a, student.id, packs.id)
  let seed = 41, today = '2026-10-01', id = first
  const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % below }
  const all = [first, pack], count: Record<string, number> = {}
  const { addDays } = await import('./time')
  const pick = <T>(items: T[]): T | undefined => items[random(items.length || 1)]
  const invoices = () => withSql(sql => sql.exec<{ id: number; owed: number }>('SELECT id, owed FROM bimbel_invoices WHERE voided_at IS NULL').toArray())
  const steps: Record<string, () => Promise<Response | null>> = {
    lesson: () => lesson(a, pick(all)!, addDays(today, -random(50)), ['hadir', 'hadir', 'alpa', 'izin'][random(4)], { startMin: 900 + 60 * random(2) }),
    moved: async () => { const row = pick(await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_student_attendance').toArray())); return row ? a.patch(`${URL}/${row.id}`, { enrollmentId: pick(all) }) : null },
    deletion: async () => { const row = pick(await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_student_attendance').toArray())); return row ? a.del(`${URL}/${row.id}`) : null },
    run: async () => { const [year, month] = addDays(today, -31 * random(3)).split('-').map(Number); return a.post('/api/bimbel/invoices/generate', { year, month }) },
    voided: async () => { const row = pick(await invoices()); return row ? a.post(`/api/bimbel/invoices/${row.id}/void`, { reason: 'acak', again: random(3) > 0 }) : null },
    payment: async () => { const row = pick((await invoices()).filter(row => row.owed > 0)); return row && random(2) ? pay(a, student.id, [[row.id, row.owed]]) : null },
    stop: async () => { if (random(4)) return null; const response = await a.post(`/api/bimbel/enrollments/${id}/stop`, { status: 'selesai', endOn: today }); if (response.ok) { id = await enrollIn(a, student.id, program.id, { startOn: today }); all.push(id) } return response },
    day: async () => { today = addDays(today, 1 + random(12)); await travel(`${today}T20:00`); return null },
  }
  const order = ['lesson', 'lesson', 'lesson', 'lesson', 'deletion', 'moved', 'moved', 'run', 'run', 'voided', 'payment', 'stop', 'day', 'day']
  for (let i = 0; i < 280; i++) {
    const name = order[random(order.length)]!, response = await steps[name]!()
    if (!response) continue
    if (response.ok) { count[name] = (count[name] ?? 0) + 1; await done(response) } else expect([400, 409], await response.text()).toContain(response.status)
  }
  for (const name of new Set(order)) if (name !== 'day') expect(count[name], `${name}: ${JSON.stringify(count)}`).toBeGreaterThan(1)
  // Two runs at the end of all: every visit of a month that is over is on a line, and the second run finds nothing.
  await travel(`${addDays(today, 32)}T09:00`)
  const now = addDays(today, 32).slice(0, 7)
  await bill(a, now)
  expect((await bill(a, now)).created).toBe(0)
  expect(await withSql(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_student_attendance WHERE status <> 'izin' AND billed_line_id IS NULL AND enrollment_id <> ? AND date < ?", pack, `${now}-01`).one().n)).toBe(0)
}, 60_000)
