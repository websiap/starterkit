import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EnrollResult, SessionReportRow, StudentCard } from './contract'
import { api, done, enrollIn, newBranch, newProgram, newStaff, newStudent, newTeacher, refused, teacherSession, travel, type Api } from './test-support'

// What is left of the packages, on the report `Sisa sesi` and on `Kartu siswa` (SPEC 6.15, 6.17).

afterEach(() => vi.useRealTimers())

const lesson = (a: Api, enrollmentId: number, date: string, status = 'hadir') => done(a.post('/api/bimbel/student-attendance', { enrollmentId, date, startMin: 900, status }))
const report = async (a: Api, query = '', cookie = a.admin) => (await done<{ items: SessionReportRow[] }>(a.get(`/api/bimbel/reports/sessions${query}`, cookie))).items
const card = (a: Api, studentId: number) => done<StudentCard>(a.get(`/api/bimbel/students/${studentId}/card`))

async function setup() {
  const a = await api()
  await travel('2026-10-01T09:00')
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Privat', [{ name: 'Paket 4', planType: 'credit', params: { sessions: 4, expiresDays: 30 }, amount: 400_000 }])
  const joins = async (name: string, dates: string[], branchId = branch) => {
    const student = await newStudent(a, branchId, { name })
    const { id } = await done<EnrollResult>(a.post(`/api/bimbel/students/${student.id}/enrollments`, { programId: program.id, startOn: '2026-10-01', payNow: true, method: 'tunai' }))
    for (const date of dates) await lesson(a, id, date)
    return { student: student.id, id }
  }
  return { a, branch, program, joins }
}
const OCTOBER = Array.from({ length: 8 }, (_, i) => `2026-10-0${i + 1}`)

describe('TC-43: the report Sisa sesi', () => {
  it('the largest debt first, then what expires soonest; an ended one while it owes; not archived; per branch; the card says the same', async () => {
    const { a, branch, joins } = await setup()
    const other = await newBranch(a, 'MLG')
    const names = async (query = '', cookie = a.admin) => (await report(a, query, cookie)).map(row => [row.studentName, row.pack.debt, row.pack.left])
    expect(await report(a)).toEqual([])
    await joins('Later', [])
    await travel('2026-10-08T20:00')
    await joins('Ani', OCTOBER.slice(0, 1))
    await joins('Budi', OCTOBER.slice(0, 7))
    const ended = await joins('Cici', OCTOBER.slice(0, 5)), quit = await joins('Dodi', OCTOBER.slice(0, 2))
    const gone = await joins('Edo', OCTOBER.slice(0, 6)), far = await joins('Fani', OCTOBER.slice(0, 5), other)
    for (const { id } of [ended, quit]) await done(a.post(`/api/bimbel/enrollments/${id}/stop`, { status: 'berhenti' }))
    for (const [path, body] of [['status', { status: 'keluar' }], ['archive', { archived: true }]] as const) await done(a.post(`/api/bimbel/students/${gone.student}/${path}`, body))
    // `Later` paid a week before Ani, so its package expires first.
    const all = [['Budi', 3, 0], ['Cici', 1, 0], ['Fani', 1, 0], ['Later', 0, 4], ['Ani', 0, 3]]
    expect(await names()).toEqual(all)
    expect((await report(a))[1]).toMatchObject({ enrollmentId: ended.id, programName: 'Privat', feeName: 'Paket 4', branchName: 'Cabang SBY', status: 'berhenti', pack: { refill: false, unpaid: false } })
    for (const row of await report(a)) expect((await card(a, row.studentId)).enrollments[0]!.pack).toEqual(row.pack)

    const staff = await newStaff(a, 'admin-sby', branch), here = all.filter(([name]) => name !== 'Fani')
    expect(await names(`?cabang=${branch}`)).toEqual(here)
    expect(await names('', staff)).toEqual(here)
    expect((await a.get(`/api/bimbel/reports/sessions?cabang=${other}`, staff)).status).toBe(404)
    expect((await a.get(`/api/bimbel/students/${far.student}/card`, staff)).status).toBe(404)
    const teacher = await newTeacher(a, [branch])
    expect((await a.get('/api/bimbel/reports/sessions', await teacherSession(a, teacher.id, 'bu-sari'))).status).toBe(403)

    // Settled, it leaves the report. What expired is not left.
    await done(a.post(`/api/bimbel/enrollments/${ended.id}/debt`, { way: 'hapus', debt: 1, reason: 'Pindah' }))
    await travel('2026-11-01T09:00')
    expect(await names(`?cabang=${branch}`)).toEqual([['Budi', 3, 0], ['Ani', 0, 3], ['Later', 0, 0]])
  })
})

describe('Kartu siswa', () => {
  it('each package with its own expiry, what was used, cancelled and lost; and what pays for each lesson', async () => {
    const { a, joins } = await setup()
    await travel('2026-10-08T20:00')
    const { student, id } = await joins('Ani', OCTOBER.slice(0, 2))
    await lesson(a, id, '2026-10-03', 'izin')
    const line = await done<{ lines: { id: number }[] }>(a.get(`/api/bimbel/invoices/${(await card(a, student)).invoices[0]!.id}`))
    await done(a.post(`/api/bimbel/invoice-lines/${line.lines[0]!.id}/credit-notes`, { amount: 100_000, reason: 'Libur', sessions: 1 }))
    await travel('2026-11-10T09:00')
    for (const date of ['2026-11-08', '2026-11-09']) await lesson(a, id, date)
    const found = await card(a, student)
    expect(found.enrollments[0]).toMatchObject({
      pack: { left: 0, debt: 2 }, debtSince: '2026-11-08', openVisits: null,
      lots: [{ description: 'Paket 4', grantedOn: '2026-10-08', expiresOn: '2026-11-07', sessions: 4, used: 2, cancelled: 1, free: 1, expired: true }],
    })
    expect(found.lessons.map(item => [item.date, item.effect, item.cover, item.invoiceId])).toEqual([
      ['2026-11-09', 'hutang', null, null], ['2026-11-08', 'hutang', null, null], ['2026-10-03', null, null, null], ['2026-10-02', 'paket', 'Paket 4', null], ['2026-10-01', 'paket', 'Paket 4', null],
    ])
    // During a leave the expiry waits, so what is free is not lost yet.
    const { student: resting, id: paused } = await joins('Budi', [])
    await done(a.post(`/api/bimbel/enrollments/${paused}/leave`, { date: '2026-11-11' }))
    await travel('2026-12-20T09:00')
    expect((await card(a, resting)).enrollments[0]).toMatchObject({ pack: { left: 4 }, lots: [{ free: 4, expired: false }] })
  })

  it('visits not billed yet, and the invoice that billed the others', async () => {
    const { a, branch } = await setup()
    const daily = await newProgram(a, 'Harian', [{ name: 'Kunjungan', planType: 'usage', params: { dueAfterDays: 7 }, amount: 45_000 }])
    const student = await newStudent(a, branch, { name: 'Ani' }), id = await enrollIn(a, student.id, daily.id)
    await travel('2026-11-02T09:00')
    for (const date of ['2026-10-05', '2026-10-06']) await lesson(a, id, date)
    await lesson(a, id, '2026-10-07', 'alpa')
    expect((await card(a, student.id)).enrollments[0]).toMatchObject({ pack: null, lots: [], openVisits: 2 })
    await done(a.post('/api/bimbel/invoices/generate', { year: 2026, month: 11 }))
    await lesson(a, id, '2026-11-02')
    const found = await card(a, student.id)
    expect(found.enrollments[0]!.openVisits).toBe(1)
    const invoice = found.invoices[0]!.id
    expect(found.lessons.map(item => [item.date, item.effect, item.invoiceId])).toEqual([['2026-11-02', 'kunjungan', null], ['2026-10-07', null, null], ['2026-10-06', 'ditagih', invoice], ['2026-10-05', 'ditagih', invoice]])
  })
})

it('a wrong branch in the address is refused', async () => {
  const a = await api()
  await refused(() => a.get('/api/bimbel/reports/sessions?cabang=x'), 400, 'Cabang tidak valid.')
})
