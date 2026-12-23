import { expect, it } from 'vitest'
import type { EnrollmentPause, StudentCard, StudentChange } from './contract'
import { addMonths } from './periods'
import { addDays } from './time'
import { api, currentMonth, enrollIn, json, linesOf, newBranch, newProgram, newStaff, newStudent, newTeacher, run, teacherSession, withSql, type Api } from './test-support'

const card = async (a: Api, student: number) => json<StudentCard>(await a.get(`/api/bimbel/students/${student}/card`))
const status = (a: Api, student: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/students/${student}/status`, body, cookie)
const leave = (a: Api, enrollment: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/enrollments/${enrollment}/leave`, body, cookie)
const back = (a: Api, enrollment: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/enrollments/${enrollment}/return`, body, cookie)
const pauses = async (a: Api, student: number) => Object.fromEntries((await card(a, student)).enrollments.map(enrollment => [enrollment.programName, enrollment.pauses])) as Record<string, EnrollmentPause[]>
const keys = async (student: number, name: string) => (await linesOf(student)).filter(line => line.description.startsWith(name)).map(line => line.key)
const refused = async (response: Response, code: number, error: string) => {
  expect(response.status, error).toBe(code)
  expect(await json(response)).toMatchObject({ error })
}

/** A student in two programs since three months ago; nothing is issued for this month yet. */
async function setup() {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const { today } = await currentMonth(a)
  const ym = today.slice(0, 7)
  const start = `${addMonths(ym, -3)}-01`
  const first = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { periods: 6, dueDay: 31 }, amount: 200000 }])
  const second = await newProgram(a, 'Intensif', [{ name: 'Modul', planType: 'recurring', params: { dueDay: 31 }, amount: 50000 }, { name: 'Paket', planType: 'installment', params: { count: 6, dueDay: 5 }, amount: 600000 }])
  const student = (await newStudent(a, branch)).id
  await enrollIn(a, student, first.id, { startOn: start })
  await enrollIn(a, student, second.id, { startOn: start })
  // As if the run of this month has not been yet.
  await withSql(sql => {
    sql.exec('DELETE FROM bimbel_invoice_lines WHERE period_key = ? OR period_key = ?', ym, 'cicil-4')
    sql.exec('DELETE FROM bimbel_invoices WHERE id NOT IN (SELECT invoice_id FROM bimbel_invoice_lines)')
  })
  const enrollments = Object.fromEntries((await card(a, student)).enrollments.map(enrollment => [enrollment.programName, enrollment.id])) as Record<'Bulanan' | 'Intensif', number>
  return { a, branch, student, today, ym, enrollments, month: (offset: number) => addMonths(ym, offset) }
}

it('TC-30: skips the periods whose first day is in a leave, whenever they are generated, and prolongs nothing; instalments go on', async () => {
  const { a, student, today, ym, month } = await setup()
  const change = await json<StudentChange>(await status(a, student, { status: 'cuti', date: `${ym}-01` }))
  expect(change.student).toMatchObject({ status: 'cuti', pausedPrograms: 2 })
  expect(await pauses(a, student)).toEqual({ Bulanan: [{ fromOn: `${ym}-01`, toOn: null }], Intensif: [{ fromOn: `${ym}-01`, toOn: null }] })
  await run(ym)
  await run(month(1))
  expect(await keys(student, 'SPP')).toEqual([month(-3), month(-2), month(-1)])
  expect(await keys(student, 'Paket')).toEqual(['cicil-1', 'cicil-2', 'cicil-3', 'cicil-4', 'cicil-5'])
  // Back, as if today were two months later: this month and the next stay skipped, also when they are generated again.
  await withSql(sql => sql.exec('UPDATE bimbel_enrollment_pauses SET to_on = ?', `${month(2)}-01`).toArray())
  await withSql(sql => sql.exec("UPDATE bimbel_students SET status = 'aktif'").toArray())
  for (const offset of [0, 1, 2, 3, 4]) await run(month(offset))
  // Six periods: the last one is the sixth month from the start, whatever the leave skipped.
  expect(await keys(student, 'SPP')).toEqual([month(-3), month(-2), month(-1)])
  expect(await keys(student, 'Modul')).toEqual([month(-3), month(-2), month(-1), month(3), month(4)])
  expect(today.startsWith(ym)).toBe(true)
})

it('TC-30: back on the 1st bills this month at once, back on the 2nd does not, and back on the first day leaves no leave', async () => {
  const { a, student, today, ym, enrollments, month } = await setup()
  const set = (from: string) => withSql(sql => { sql.exec("UPDATE bimbel_students SET status = 'cuti'"); sql.exec('DELETE FROM bimbel_enrollment_pauses'); for (const id of Object.values(enrollments)) sql.exec('INSERT INTO bimbel_enrollment_pauses (enrollment_id, from_on) VALUES (?, ?)', id, from) })
  if (today > `${ym}-01`) {
    await set(`${month(-1)}-10`)
    expect(await json(await status(a, student, { status: 'aktif', date: `${ym}-02` }))).toMatchObject({ student: { status: 'aktif', pausedPrograms: 0 }, issued: 1 }) // the instalment
    expect((await keys(student, 'SPP')).includes(ym)).toBe(false)
    expect((await pauses(a, student)).Bulanan).toEqual([{ fromOn: `${month(-1)}-10`, toOn: `${ym}-01` }])
  }
  await set(`${month(-1)}-10`)
  const { issued } = await json<StudentChange>(await status(a, student, { status: 'aktif', date: `${ym}-01` }))
  expect(issued).toBeGreaterThan(0)
  expect((await keys(student, 'SPP')).at(-1)).toBe(ym)
  expect((await keys(student, 'Modul')).at(-1)).toBe(ym)
  expect((await pauses(a, student)).Bulanan).toEqual([{ fromOn: `${month(-1)}-10`, toOn: addDays(`${ym}-01`, -1) }])
  await set(today)
  await status(a, student, { status: 'aktif' })
  expect(await pauses(a, student)).toEqual({ Bulanan: [], Intensif: [] })
})

it('TC-30: pausing one program leaves the other billed; it may start later and be dropped before it does', async () => {
  const { a, student, today, ym, enrollments, month } = await setup()
  expect(await json(await leave(a, enrollments.Bulanan, { date: `${ym}-01` }))).toEqual({ fromOn: `${ym}-01`, toOn: null })
  await refused(await leave(a, enrollments.Bulanan, { date: today }), 409, 'Program ini sudah cuti.')
  expect((await card(a, student)).student).toMatchObject({ status: 'aktif', pausedPrograms: 1 })
  await run(ym)
  expect(await keys(student, 'SPP')).not.toContain(ym)
  expect(await keys(student, 'Modul')).toContain(ym)
  expect(await json(await back(a, enrollments.Bulanan, { date: `${ym}-01` }))).toEqual({ issued: 1 })
  expect(await keys(student, 'SPP')).toContain(ym)
  await refused(await back(a, enrollments.Bulanan, {}), 409, 'Program ini tidak sedang cuti.')

  await leave(a, enrollments.Intensif, { date: `${month(1)}-01` })
  await run(month(1))
  expect(await keys(student, 'Modul')).not.toContain(month(1))
  expect(await json(await back(a, enrollments.Intensif, {}))).toEqual({ issued: 0 })
  expect((await pauses(a, student)).Intensif).toEqual([])
  // A leave of the whole student takes the planned one along, and its end ends both.
  await leave(a, enrollments.Intensif, { date: `${month(1)}-01` })
  await status(a, student, { status: 'cuti', date: today })
  expect((await pauses(a, student)).Intensif).toEqual([{ fromOn: today, toOn: null }])
  await refused(await back(a, enrollments.Intensif, {}), 409, 'Siswa sedang cuti dari semua programnya. Aktifkan lagi siswanya.')
  await refused(await leave(a, enrollments.Intensif, {}), 409, 'Siswa sedang cuti dari semua programnya. Aktifkan lagi siswanya.')
})

it('TC-30: refuses dates outside the leave, and then changes nothing; ending a program closes its leave', async () => {
  const { a, branch, student, today, ym, enrollments } = await setup()
  await refused(await status(a, student, { status: 'cuti', date: '' }), 400, 'Hari pertama cuti wajib diisi.')
  await refused(await status(a, student, { status: 'cuti', date: addDays(today, 1) }), 400, 'Hari pertama cuti paling lambat hari ini.')
  await refused(await leave(a, enrollments.Bulanan, { date: 'kemarin' }), 400, 'Hari pertama cuti wajib diisi.')
  expect((await card(a, student)).student).toMatchObject({ status: 'aktif', pausedPrograms: 0 })
  // Before the enrollment began: from its start.
  await status(a, student, { status: 'cuti', date: '2020-01-01' })
  expect((await pauses(a, student)).Bulanan).toEqual([{ fromOn: `${addMonths(ym, -3)}-01`, toOn: null }])
  for (const [date, error] of [['', 'Tanggal kembali wajib diisi.'], [addDays(today, 1), 'Tanggal kembali paling lambat hari ini.'], [addDays(`${addMonths(ym, -3)}-01`, -1), 'Tanggal kembali tidak boleh sebelum hari pertama cuti.']] as const) await refused(await status(a, student, { status: 'aktif', date }), 400, error)
  expect((await card(a, student)).student).toMatchObject({ status: 'cuti', pausedPrograms: 2 })

  await a.post(`/api/bimbel/enrollments/${enrollments.Bulanan}/stop`, { status: 'berhenti' })
  expect((await pauses(a, student)).Bulanan).toEqual([{ fromOn: `${addMonths(ym, -3)}-01`, toOn: today }])
  await refused(await leave(a, enrollments.Bulanan, {}), 409, 'Program ini sudah berakhir.')
  await status(a, student, { status: 'keluar' })
  expect(await withSql(sql => sql.exec('SELECT id FROM bimbel_enrollment_pauses WHERE to_on IS NULL').toArray())).toEqual([])

  const away = await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))
  const teacher = await teacherSession(a, (await newTeacher(a, [branch])).id, 'bu-sari')
  for (const act of [leave, back]) {
    expect((await act(a, enrollments.Intensif, {}, away)).status).toBe(404)
    expect((await act(a, enrollments.Intensif, {}, teacher)).status).toBe(403)
  }
})

it('a leave from the day a program starts also covers its first month; a branch admin may record it, and it is in the log', async () => {
  const { a, branch, ym, today } = await setup()
  const staff = await newStaff(a, 'admin-sby', branch)
  const program = await newProgram(a, 'Privat', [{ name: 'Les', planType: 'recurring', params: {}, amount: 1, validFrom: `${addMonths(ym, 1)}-01` }]) // no price yet, so nothing is issued
  const student = (await newStudent(a, branch, { name: 'Citra' })).id
  await enrollIn(a, student, program.id, { startOn: today })
  const id = (await card(a, student)).enrollments[0]!.id
  expect((await leave(a, id, {}, staff)).status).toBe(200)
  await withSql(sql => sql.exec('UPDATE bimbel_enrollment_fees SET amount = 100000 WHERE enrollment_id = ?', id).toArray())
  await run(ym)
  expect(await linesOf(student)).toEqual([])
  expect(await json(await back(a, id, {}, staff))).toEqual({ issued: 1 })
  expect(await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action LIKE 'Cuti%' ORDER BY id").toArray().map(row => row.action))).toEqual(['Cuti dimulai', 'Cuti berakhir'])
})
