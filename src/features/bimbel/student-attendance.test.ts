import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LessonDay, LessonRow, LessonSaved, LessonStrip, LessonStudent } from './contract'
import { api, done, enrollIn, newBranch, newProgram, newStaff, newStudent, newTeacher, refused, teacherSession, travel, withSql, type Api } from './test-support'

// Student attendance (SPEC 6.14). Tests stand still at Wednesday 2027-03-10, 00:30 in the business timezone: in UTC it is
// still the 9th, so a day worked out in UTC shows.

afterEach(() => vi.useRealTimers())

const URL = '/api/bimbel/student-attendance'
const NOW = '2027-03-10T00:30', TODAY = '2027-03-10', WEDNESDAY = 3
const HOUR = 15 * 60

const slot = (a: Api, branch: number, teacherId: number, studentId: number | null, startMin = HOUR, weekday = WEDNESDAY) =>
  done(a.post(`/api/bimbel/sessions?cabang=${branch}`, { teacherId, studentId, weekday, startMin, endMin: startMin + 60 }))

/** Two branches; Bu Sari has Ani (assigned) and Beni (in the schedule); Citra belongs to nobody. All enrolled since 1 March. */
async function setup() {
  const a = await api()
  await travel('2027-03-01T09:00')
  const branch = await newBranch(a, 'SBY'), other = await newBranch(a, 'MLG')
  const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 251000 }])
  const sari = await newTeacher(a, [branch]), rudi = await newTeacher(a, [branch], { name: 'Pak Rudi', employeeNo: 'G-002' })
  const student = async (name: string) => { const s = await newStudent(a, branch, { name }); return { id: s.id, name, enrollmentId: await enrollIn(a, s.id, program.id) } }
  const ani = await student('Ani'), beni = await student('Beni'), citra = await student('Citra')
  await done(a.put(`/api/bimbel/students/${ani.id}/teacher`, { teacherId: sari.id }))
  await slot(a, branch, sari.id, ani.id)
  await slot(a, branch, sari.id, beni.id, HOUR + 60)
  await slot(a, branch, rudi.id, citra.id)
  const guru = await teacherSession(a, sari.id, 'bu-sari'), staff = await newStaff(a, 'admin-sby', branch), stranger = await newStaff(a, 'admin-mlg', other)
  await travel(NOW)
  const tap = (enrollmentId: number, status: string, over: Record<string, unknown> = {}, cookie = a.admin) => a.post(URL, { enrollmentId, date: TODAY, startMin: HOUR, status, ...over }, cookie)
  const list = async (cookie = a.admin, date = TODAY) => (await done<LessonDay>(a.get(`${URL}?tanggal=${date}`, cookie))).rows
  return { a, branch, other, program, sari, rudi, ani, beni, citra, guru, staff, stranger, tap, list }
}
const names = (rows: LessonRow[]) => rows.map(row => row.student?.name ?? null)
const records = () => withSql(sql => sql.exec('SELECT enrollment_id, date, start_min, status, teacher_id, note FROM bimbel_student_attendance ORDER BY id').toArray())

describe('who may record (TC-37)', () => {
  it('a teacher sees and records only the own students, assigned or in the own schedule', async () => {
    const { ani, beni, citra, guru, tap, list, a, sari } = await setup()
    expect(names(await list(guru))).toEqual(['Ani', 'Beni'])
    expect(names(await list())).toEqual(['Ani', 'Citra', 'Beni'])
    const saved = await done<LessonSaved>(tap(ani.enrollmentId, 'hadir', {}, guru))
    expect(saved).toMatchObject({ studentId: ani.id, date: TODAY, rows: [{ startMin: HOUR, endMin: HOUR + 60, extra: false, student: { name: 'Ani' }, lesson: { status: 'hadir', note: '', effect: null } }] })
    await done(tap(beni.enrollmentId, 'izin', { startMin: HOUR + 60 }, guru))
    await refused(() => tap(citra.enrollmentId, 'hadir', {}, guru), 404, 'Siswa tidak ditemukan.')
    await refused(() => tap(99999, 'hadir', {}, guru), 404, 'Siswa tidak ditemukan.')

    // The admin records Citra; for the teacher that record does not exist either.
    const { rows } = await done<LessonSaved>(tap(citra.enrollmentId, 'alpa'))
    const id = rows[0]!.lesson!.id
    await refused(() => a.patch(`${URL}/${id}`, { note: 'x' }, guru), 404, 'Kehadiran tidak ditemukan.')
    await refused(() => a.del(`${URL}/${id}`, guru), 404, 'Kehadiran tidak ditemukan.')
    const picks = await done<{ items: LessonStudent[] }>(a.get(`${URL}/students?tanggal=${TODAY}`, guru))
    expect(picks.items.map(item => item.name)).toEqual(['Ani', 'Beni'])
    // A teacher's record is under the own name, whatever the request says.
    expect(await records()).toMatchObject([{ teacher_id: sari.id }, { teacher_id: sari.id, status: 'izin' }, { status: 'alpa' }])
  })

  it('a teacher records today and up to 7 days back in the business timezone; an admin any past day; nobody a future one', async () => {
    const { ani, guru, staff, tap, a } = await setup()
    const late = 'Guru hanya bisa mencatat sampai 7 hari ke belakang. Minta Admin Cabang.', future = 'Kehadiran tidak bisa dicatat untuk tanggal yang akan datang.'
    await done(tap(ani.enrollmentId, 'hadir', { date: '2027-03-10' }, guru))
    await done(tap(ani.enrollmentId, 'hadir', { date: '2027-03-03' }, guru))
    await refused(() => tap(ani.enrollmentId, 'hadir', { date: '2027-03-02' }, guru), 400, late)
    await refused(() => a.get(`${URL}?tanggal=2027-03-02`, guru), 400, late)
    const { rows } = await done<LessonSaved>(tap(ani.enrollmentId, 'hadir', { date: '2027-03-02' }, staff))
    await refused(() => a.patch(`${URL}/${rows[0]!.lesson!.id}`, { note: 'x' }, guru), 400, late)
    await refused(() => a.del(`${URL}/${rows[0]!.lesson!.id}`, guru), 400, late)
    for (const cookie of [guru, staff, a.admin]) await refused(() => tap(ani.enrollmentId, 'hadir', { date: '2027-03-11' }, cookie), 400, future)

    const strip = await done<LessonStrip>(a.get(`${URL}/days`, guru))
    expect(strip.today).toBe(TODAY)
    expect(strip.days.map(day => day.date)).toEqual(['03', '04', '05', '06', '07', '08', '09', '10'].map(day => `2027-03-${day}`))
    // Only Wednesdays have lessons; Beni still waits on both.
    expect(strip.days.filter(day => day.lessons).map(day => [day.date, day.waiting])).toEqual([['2027-03-03', true], ['2027-03-10', true]])
  })

  it('a branch admin stays in the own branch', async () => {
    const { ani, staff, stranger, tap, list, a, branch, other } = await setup()
    const { rows } = await done<LessonSaved>(tap(ani.enrollmentId, 'hadir', {}, staff))
    const id = rows[0]!.lesson!.id
    expect(await list(stranger)).toEqual([])
    expect((await done<LessonDay>(a.get(`${URL}?cabang=${other}`))).rows).toEqual([])
    await refused(() => a.get(`${URL}?cabang=${branch}`, stranger), 404, 'Cabang tidak ditemukan.')
    await refused(() => a.get(`${URL}/days?cabang=${branch}`, stranger), 404, 'Cabang tidak ditemukan.')
    await refused(() => tap(ani.enrollmentId, 'alpa', {}, stranger), 404, 'Siswa tidak ditemukan.')
    await refused(() => a.patch(`${URL}/${id}`, { note: 'x' }, stranger), 404, 'Kehadiran tidak ditemukan.')
    await refused(() => a.del(`${URL}/${id}`, stranger), 404, 'Kehadiran tidak ditemukan.')
    expect((await done<{ items: LessonStudent[] }>(a.get(`${URL}/students?tanggal=${TODAY}`, stranger))).items).toEqual([])
    const nobody = (await a.member('tamu')).cookie
    await refused(() => a.get(URL, nobody), 403, 'Anda tidak punya akses ke halaman ini.')
    await refused(() => tap(ani.enrollmentId, 'alpa', {}, nobody), 403, 'Anda tidak punya akses ke halaman ini.')
  })

  it('no answer to a teacher holds an amount', async () => {
    const { a, ani, guru, tap } = await setup()
    const texts = [
      await tap(ani.enrollmentId, 'hadir', {}, guru), await a.get(URL, guru), await a.get(`${URL}/days`, guru), await a.get(`${URL}/students?tanggal=${TODAY}`, guru),
      await a.get('/api/bimbel/me/students', guru), await a.get('/api/bimbel/me/schedule', guru), await a.get('/api/bimbel/dashboard', guru),
    ].map(answer => answer.text())
    for (const text of await Promise.all(texts)) expect(text).not.toMatch(/251.?000|Rp|amount|price|paid|owed|balance|invoice|INV\//i)
  })
})

describe('recording (TC-37)', () => {
  it('a tap sent twice, or two at once, saves one record; another tap changes it', async () => {
    const { ani, guru, staff, tap, sari } = await setup()
    const both = await Promise.all([tap(ani.enrollmentId, 'hadir', {}, guru), tap(ani.enrollmentId, 'hadir', {}, staff), tap(ani.enrollmentId, 'hadir', {}, guru)])
    expect(both.map(answer => answer.status)).toEqual([200, 200, 200])
    expect(await records()).toEqual([{ enrollment_id: ani.enrollmentId, date: TODAY, start_min: HOUR, status: 'hadir', teacher_id: sari.id, note: '' }])
    await done(tap(ani.enrollmentId, 'izin', { note: ' Sakit gigi ' }, guru))
    await done(tap(ani.enrollmentId, 'alpa', {}, guru))
    expect(await records()).toMatchObject([{ status: 'alpa', note: 'Sakit gigi' }])
    await refused(() => tap(ani.enrollmentId, 'hadir', { fresh: true }, staff), 409, 'Kehadiran sesi ini sudah dicatat.')
  })

  it('refuses a day outside the enrollment or in a leave, and what is not filled in', async () => {
    const { a, ani, beni, branch, citra, tap, list } = await setup()
    await refused(() => tap(ani.enrollmentId, 'hadir', { date: '2027-02-28' }), 400, 'Siswa tidak ikut program ini di tanggal itu.')
    await done(a.post(`/api/bimbel/enrollments/${ani.enrollmentId}/leave`, { date: '2027-03-08' }))
    await refused(() => tap(ani.enrollmentId, 'hadir'), 400, 'Siswa sedang cuti di tanggal ini.')
    await done(tap(ani.enrollmentId, 'hadir', { date: '2027-03-07' }))
    await done(a.post(`/api/bimbel/enrollments/${beni.enrollmentId}/stop`, { status: 'berhenti', endOn: '2027-03-09' }))
    await refused(() => tap(beni.enrollmentId, 'hadir'), 400, 'Siswa tidak ikut program ini di tanggal itu.')
    await done(tap(beni.enrollmentId, 'hadir', { date: '2027-03-09' }))
    expect((await list()).map(row => [row.student?.name, row.enrollmentId !== null, row.onLeave])).toEqual([['Ani', false, true], ['Citra', true, false], ['Beni', false, false]])
    // Neither can be recorded, so once Citra is, the day waits for nobody.
    await done(tap(citra.enrollmentId, 'hadir'))
    expect((await done<LessonStrip>(a.get(`${URL}/days?cabang=${branch}`))).days.at(-1)).toEqual({ date: TODAY, lessons: true, waiting: false })

    for (const [over, error] of [[{ status: 'sakit' }, 'Pilih Hadir, Izin, atau Alpa.'], [{ date: '' }, 'Tanggal wajib diisi.'], [{ startMin: 1440 }, 'Jam mulai wajib diisi.'], [{ enrollmentId: null }, 'Pilih programnya.'],
      [{ status: 'alpa', note: 'x'.repeat(201) }, 'Catatan paling banyak 200 karakter.']] as const) await refused(() => tap(citra.enrollmentId, 'hadir', over), 400, error)
  })

  it('takes a lesson outside the schedule and a student of a group session', async () => {
    const { a, ani, citra, branch, guru, rudi, sari, tap, list } = await setup()
    await slot(a, branch, rudi.id, null, HOUR + 120)
    await done(tap(ani.enrollmentId, 'hadir', { startMin: 9 * 60, fresh: true, note: 'Pengganti' }, guru))
    // The group's teacher is named by the row; without one it is the student's own.
    await done(tap(citra.enrollmentId, 'hadir', { startMin: HOUR + 120, teacherId: rudi.id, fresh: true }))
    await done(tap(ani.enrollmentId, 'hadir', { startMin: 10 * 60, fresh: true }))
    await refused(() => tap(citra.enrollmentId, 'hadir', { startMin: 60, teacherId: 9999, fresh: true }), 404, 'Guru tidak ditemukan.')
    expect((await list()).map(row => [row.startMin / 60, row.student?.name ?? null, row.extra, row.teacherId])).toEqual([
      [9, 'Ani', true, sari.id], [10, 'Ani', true, sari.id], [15, 'Ani', false, sari.id], [15, 'Citra', false, rudi.id], [16, 'Beni', false, sari.id], [17, null, false, rudi.id], [17, 'Citra', true, rudi.id]])
  })

  it('the program starts with the one last recorded at that hour, else the oldest, and can be changed', async () => {
    const { a, ani, citra, tap, list } = await setup()
    const second = await newProgram(a, 'Bahasa Inggris', [{ name: 'Modul', planType: 'one_time', amount: 50000 }])
    const english = await enrollIn(a, ani.id, second.id, { startOn: '2027-03-02' })
    const row = async () => (await list()).find(item => item.student?.id === ani.id)!
    expect(await row()).toMatchObject({ enrollmentId: ani.enrollmentId, programs: [{ name: 'Bulanan' }, { name: 'Bahasa Inggris' }] })
    await done(tap(english, 'hadir', { date: '2027-03-03' }))
    expect((await row()).enrollmentId).toBe(english)

    const { rows } = await done<LessonSaved>(tap(english, 'hadir', { note: 'Bab 2' }))
    const id = rows[0]!.lesson!.id
    // One student is at one lesson at a time, whatever the program.
    await refused(() => tap(ani.enrollmentId, 'hadir'), 409, 'Kehadiran sesi ini sudah dicatat.')
    await refused(() => a.patch(`${URL}/${id}`, { enrollmentId: citra.enrollmentId }), 404, 'Program siswa tidak ditemukan.')
    const moved = await done<LessonSaved>(a.patch(`${URL}/${id}`, { enrollmentId: ani.enrollmentId }))
    expect(moved.rows).toMatchObject([{ enrollmentId: ani.enrollmentId, lesson: { id, status: 'hadir', note: 'Bab 2' } }])
    await done(tap(english, 'hadir', { date: '2027-03-04' }))
  })

  it('keeps changes and deletions by an admin in the log, not those by a teacher; an archived student is closed', async () => {
    const { a, ani, guru, staff, tap } = await setup()
    const { rows } = await done<LessonSaved>(tap(ani.enrollmentId, 'hadir', {}, guru))
    const id = rows[0]!.lesson!.id
    await done(tap(ani.enrollmentId, 'izin', {}, guru))
    await done(tap(ani.enrollmentId, 'alpa', {}, staff))
    await done(tap(ani.enrollmentId, 'alpa', {}, staff))
    await done(a.patch(`${URL}/${id}`, { note: 'Tanpa kabar' }, staff))
    expect((await done<LessonSaved>(a.del(`${URL}/${id}`, staff))).rows).toMatchObject([{ student: { name: 'Ani' }, lesson: null }])
    expect(await records()).toEqual([])
    const log = await withSql(sql => sql.exec<{ username: string; action: string; detail: string }>("SELECT username, action, detail FROM bimbel_audit WHERE action LIKE 'Kehadiran%' ORDER BY id").toArray())
    expect(log.map(row => [row.username, row.action, JSON.parse(row.detail)])).toEqual([
      ['admin-sby', 'Kehadiran diubah', { studentId: ani.id, name: 'Ani', date: TODAY, from: 'Izin', to: 'Alpa' }],
      ['admin-sby', 'Kehadiran dihapus', { studentId: ani.id, name: 'Ani', date: TODAY, status: 'Alpa' }],
    ])
    await refused(() => a.del(`${URL}/${id}`, staff), 404, 'Kehadiran tidak ditemukan.')

    await done(tap(ani.enrollmentId, 'hadir', {}, staff))
    await done(a.post(`/api/bimbel/students/${ani.id}/status`, { status: 'keluar' }, staff))
    await done(a.post(`/api/bimbel/students/${ani.id}/archive`, { archived: true }, staff))
    await refused(() => tap(ani.enrollmentId, 'izin', {}, staff), 409, 'Siswa ini diarsipkan.')
  })

  it('a billed record is locked: the admin reads on which invoice, a teacher does not', async () => {
    const { a, ani, guru, tap } = await setup()
    const { rows } = await done<LessonSaved>(tap(ani.enrollmentId, 'hadir', {}, guru))
    const id = rows[0]!.lesson!.id
    const number = await withSql((sql) => {
      const line = sql.exec<{ id: number; number: string }>('SELECT l.id, x.number FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id WHERE x.student_id = ?', ani.id).one()
      sql.exec('UPDATE bimbel_student_attendance SET billed_line_id = ?', line.id)
      return line.number
    })
    const admin = `Kehadiran ini sudah ditagih di ${number}. Buat nota kredit untuk mengoreksinya.`, teacher = 'Kehadiran ini sudah ditagih. Hubungi Admin Cabang.'
    await refused(() => tap(ani.enrollmentId, 'izin'), 409, admin)
    await refused(() => a.del(`${URL}/${id}`), 409, admin)
    await refused(() => tap(ani.enrollmentId, 'izin', {}, guru), 409, teacher)
    await refused(() => a.patch(`${URL}/${id}`, { note: 'x' }, guru), 409, teacher)
    expect((await done<LessonDay>(a.get(URL, guru))).rows[0]!.lesson).toMatchObject({ effect: 'ditagih' })
  })

  it('leaves the teachers\' own attendance alone', async () => {
    const { ani, guru, tap } = await setup()
    const teachers = () => withSql(sql => sql.exec('SELECT * FROM bimbel_attendance').toArray())
    await withSql(sql => sql.exec("INSERT INTO bimbel_attendance (teacher_id, branch_id, date, status, method) SELECT id, 1, ?, 'izin', 'manual' FROM bimbel_teachers LIMIT 1", TODAY).toArray())
    const before = await teachers()
    await done(tap(ani.enrollmentId, 'hadir', {}, guru))
    expect(await teachers()).toEqual(before)
  })
})
