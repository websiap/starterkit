import { describe, expect, it } from 'vitest'
import type { MonthRow, MyAttendance, ScanResult, TodaySummary, WeekSummary } from './contract'
import { api, currentMonth, json, newBranch, newStaff, newTeacher, teacherSession, withSql } from './test-support'
import { tokensFor, windowOf } from './token'

type A = Awaited<ReturnType<typeof api>>
const SECONDS = 30

async function tokenFor(branch: number, windows = 0) {
  const secret = await withSql(sql => sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches WHERE id = ?', branch).one().qr_secret)
  return tokensFor(secret, branch, windowOf(Date.now(), SECONDS) - windows)
}
const scan = (a: A, cookie: string, body: unknown) => a.post('/api/bimbel/attendance/scan', body, cookie)
const setup = async () => {
  const a = await api()
  const branch = await newBranch(a, 'AAA')
  const teacher = await newTeacher(a, [branch])
  const guru = await teacherSession(a, teacher.id, 'bu-sari')
  return { a, branch, teacher, guru }
}
const message = async (response: Response) => (await json<{ error: string }>(response)).error

describe('scanning (TC-14)', () => {
  it('checks in, refuses an immediate second scan, checks out a minute later, then says it is complete', async () => {
    const { a, branch, guru } = await setup()
    const first = await scan(a, guru, { branchId: branch, token: (await tokenFor(branch)).token })
    expect(first.status).toBe(200)
    const checkedIn = await json<ScanResult>(first)
    expect(checkedIn).toMatchObject({ action: 'check_in', branchName: 'Cabang AAA', checkOut: null })
    expect(checkedIn.time).toMatch(/^\d\d\.\d\d$/)

    const soon = await scan(a, guru, { branchId: branch, token: (await tokenFor(branch)).token })
    expect(soon.status).toBe(409)
    expect(await message(soon)).toBe(`Anda baru saja absen datang pukul ${checkedIn.time}. Absen pulang setelah selesai mengajar.`)

    await withSql(sql => sql.exec("UPDATE bimbel_attendance SET check_in_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 minutes')"))
    const out = await scan(a, guru, { branchId: branch, code: (await tokenFor(branch)).code })
    expect(out.status).toBe(200)
    expect(await json<ScanResult>(out)).toMatchObject({ action: 'check_out' })

    const done = await scan(a, guru, { branchId: branch, token: (await tokenFor(branch)).token })
    expect(done.status).toBe(409)
    expect(await message(done)).toMatch(/^Absensi hari ini sudah lengkap \(datang \d\d\.\d\d, pulang \d\d\.\d\d\)\.$/)
    expect(await withSql(sql => sql.exec<{ method: string; status: string }>('SELECT method, status FROM bimbel_attendance').toArray())).toEqual([{ method: 'qr', status: 'hadir' }])
  })

  it('accepts the previous window and refuses window − 2, a wrong token and a missing one', async () => {
    const { a, branch, guru } = await setup()
    expect((await scan(a, guru, { branchId: branch, token: (await tokenFor(branch, 2)).token })).status).toBe(400)
    expect((await scan(a, guru, { branchId: branch, token: 'AAAAAAAAAA' })).status).toBe(400)
    expect((await scan(a, guru, { branchId: branch, code: '000000' })).status).toBe(400)
    expect((await scan(a, guru, { branchId: branch })).status).toBe(400)
    expect((await scan(a, guru, { token: (await tokenFor(branch)).token })).status).toBe(400)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_attendance').toArray().length)).toBe(0)
    expect((await scan(a, guru, { branchId: branch, token: (await tokenFor(branch, 1)).token })).status).toBe(200)
  })

  it('refuses a teacher who does not teach at the branch, a deactivated branch, and anyone who is not a teacher', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const teacher = await newTeacher(a, [one])
    const guru = await teacherSession(a, teacher.id, 'bu-sari')
    const elsewhere = await scan(a, guru, { branchId: two, token: (await tokenFor(two)).token })
    expect(elsewhere.status).toBe(403)
    expect(await message(elsewhere)).toBe('Anda tidak terdaftar mengajar di Cabang BBB.')
    const staff = await newStaff(a, 'admin-a', one)
    expect((await scan(a, staff, { branchId: one, token: (await tokenFor(one)).token })).status).toBe(403)
    expect((await scan(a, a.admin, { branchId: one, token: (await tokenFor(one)).token })).status).toBe(403)
    expect((await scan(a, (await a.member('nobody')).cookie, { branchId: one, token: (await tokenFor(one)).token })).status).toBe(403)
    await a.put(`/api/bimbel/branches/${one}`, { code: 'AAA', name: 'A', active: false })
    expect((await scan(a, guru, { branchId: one, token: (await tokenFor(one)).token })).status).toBe(409)
    expect((await scan(a, guru, { branchId: 999, token: 'AAAAAAAAAA' })).status).toBe(404)
  })

  it('lets a teacher check out at another branch; the row keeps the check-in branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const teacher = await newTeacher(a, [one, two])
    const guru = await teacherSession(a, teacher.id, 'bu-sari')
    await scan(a, guru, { branchId: one, token: (await tokenFor(one)).token })
    await withSql(sql => sql.exec("UPDATE bimbel_attendance SET check_in_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 hours')"))
    expect((await json<ScanResult>(await scan(a, guru, { branchId: two, token: (await tokenFor(two)).token }))).action).toBe('check_out')
    expect(await withSql(sql => sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_attendance').one().branch_id)).toBe(one)
  })

  it('refuses a scan on a day recorded as permission, sick or absent', async () => {
    const { a, branch, teacher, guru } = await setup()
    const { today } = await currentMonth(a)
    await a.put(`/api/bimbel/attendance/${teacher.id}?cabang=${branch}`, { date: today, status: 'izin', note: 'Acara keluarga' })
    const refused = await scan(a, guru, { branchId: branch, token: (await tokenFor(branch)).token })
    expect(refused.status).toBe(409)
    expect(await message(refused)).toBe('Hari ini tercatat izin. Hubungi admin cabang.')
  })
})

describe('manual entries', () => {
  it('records and corrects a day, audits it, and keeps a branch admin inside their branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const mine = await newTeacher(a, [one], { employeeNo: 'G-1' })
    const theirs = await newTeacher(a, [two], { employeeNo: 'G-2', name: 'Guru B' })
    const cookie = await newStaff(a, 'admin-a', one)
    const { today } = await currentMonth(a)
    const put = (teacher: number, body: unknown, branch: number | null, who = cookie) => a.put(`/api/bimbel/attendance/${teacher}${branch ? `?cabang=${branch}` : ''}`, body, who)
    expect((await put(mine.id, { date: today, status: 'hadir', checkIn: '07:30', checkOut: '12:00' }, null)).status).toBe(200)
    expect((await put(mine.id, { date: today, status: 'hadir', checkIn: '07:45', checkOut: '12:00' }, null)).status).toBe(200)
    expect(await withSql(sql => sql.exec<{ method: string; status: string }>('SELECT method, status FROM bimbel_attendance').toArray())).toEqual([{ method: 'manual', status: 'hadir' }])
    expect((await put(theirs.id, { date: today, status: 'hadir', checkIn: '07:30' }, null)).status).toBe(404)
    expect((await put(mine.id, { date: today, status: 'sakit' }, two)).status).toBe(404)
    expect((await put(theirs.id, { date: today, status: 'sakit' }, two, a.admin)).status).toBe(200)
    expect((await put(mine.id, { date: today, status: 'hadir', checkIn: '12:00', checkOut: '07:00' }, null)).status).toBe(400)
    expect((await put(mine.id, { date: today, status: 'hadir' }, null)).status).toBe(400)
    expect((await put(mine.id, { date: today, status: 'bolos' }, null)).status).toBe(400)
    expect((await put(mine.id, { date: '2999-01-01', status: 'izin' }, null)).status).toBe(400)
    expect((await put(mine.id, { date: today, status: 'alpa', checkIn: '08:00', note: 'Tanpa kabar' }, null)).status).toBe(200)
    expect(await withSql(sql => sql.exec<{ check_in_at: string | null; status: string; note: string }>('SELECT check_in_at, status, note FROM bimbel_attendance WHERE teacher_id = ?', mine.id).one())).toEqual({ check_in_at: null, status: 'alpa', note: 'Tanpa kabar' })
    expect((await a.put(`/api/bimbel/attendance/${mine.id}`, { date: today, status: 'izin' })).status).toBe(400)
    expect((await a.put(`/api/bimbel/attendance/${mine.id}`, { date: today, status: 'izin' }, (await a.member('guru')).cookie)).status).toBe(403)
    expect(await withSql(sql => sql.exec("SELECT 1 FROM bimbel_audit WHERE action = 'Absensi dicatat'").toArray().length)).toBe(4)
  })
})

describe('summaries', () => {
  it('lists today’s teachers: scheduled ones first in the counts, arrived, left, teaching now, permission and not yet', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const names = ['Ani', 'Budi', 'Citra', 'Dewi', 'Eko']
    const teachers = []
    for (const [index, name] of names.entries()) teachers.push(await newTeacher(a, [branch], { name, employeeNo: `G-${index}` }))
    const { today } = await currentMonth(a)
    const defaults = await json<{ weekdays: number[] }>(await a.get('/api/bimbel/defaults'))
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7
    if (!defaults.weekdays.includes(weekday)) await a.put('/api/bimbel/lesson-days', { weekdays: [...defaults.weekdays, weekday] })
    // Sessions today for Ani, Budi, Citra, Dewi (Eko is not scheduled). Ani's covers the whole day so she is "teaching now".
    for (const [index, teacher] of teachers.slice(0, 4).entries()) {
      const [start, end] = index === 0 ? [6 * 60, 22 * 60] : [6 * 60 + 10 * index, 6 * 60 + 10 * index + 20]
      expect((await a.post(`/api/bimbel/sessions?cabang=${branch}`, { teacherId: teacher.id, weekday, startMin: start, endMin: end })).status).toBe(201)
    }
    const guru = await teacherSession(a, teachers[0]!.id, 'ani')
    await scan(a, guru, { branchId: branch, token: (await tokenFor(branch)).token })
    const put = (teacher: number, body: unknown) => a.put(`/api/bimbel/attendance/${teacher}?cabang=${branch}`, body)
    await put(teachers[1]!.id, { date: today, status: 'hadir', checkIn: '07:00', checkOut: '09:00' })
    await put(teachers[2]!.id, { date: today, status: 'izin', note: 'Acara' })
    const summary = await json<TodaySummary>(await a.get(`/api/bimbel/attendance/today?cabang=${branch}`))
    expect(summary.date).toBe(today)
    expect(summary.counts).toEqual({ scheduled: 4, arrived: 2, left: 1, teachingNow: expect.any(Number), izin: 1, sakit: 0, alpa: 0, notYet: 1 })
    const byName = Object.fromEntries(summary.rows.map(row => [row.name, row]))
    expect(byName.Ani).toMatchObject({ status: 'hadir', checkOut: null, scheduled: true })
    const minute = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number)
    const now = minute[0]! * 60 + minute[1]!
    // Ani's session covers 06:00–22:00, the longest a session can be, so she is teaching now exactly when it is that time.
    expect(byName.Ani!.teachingNow).toBe(now >= 6 * 60 && now < 22 * 60)
    expect(byName.Budi).toMatchObject({ checkIn: '07.00', checkOut: '09.00', teachingNow: false })
    expect(byName.Citra).toMatchObject({ status: 'izin', note: 'Acara' })
    expect(byName.Dewi).toMatchObject({ status: 'belum', scheduled: true })
    expect(byName.Eko).toBeUndefined()
    expect((await a.get('/api/bimbel/attendance/today')).status).toBe(400)
  })

  it('falls back to every active teacher of the branch when nobody is scheduled', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await newTeacher(a, [branch], { name: 'Ani', employeeNo: 'G-1' })
    await newTeacher(a, [branch], { name: 'Budi', employeeNo: 'G-2' })
    const off = await newTeacher(a, [branch], { name: 'Nonaktif', employeeNo: 'G-3' })
    await a.post(`/api/bimbel/teachers/${off.id}/active`, { active: false })
    const summary = await json<TodaySummary>(await a.get(`/api/bimbel/attendance/today?cabang=${branch}`))
    expect(summary.rows.map(row => row.name)).toEqual(['Ani', 'Budi'])
    expect(summary.counts).toMatchObject({ scheduled: 2, notYet: 2 })
  })

  it('totals the last seven days and the month, with average hours', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const ani = await newTeacher(a, [branch], { name: 'Ani', employeeNo: 'G-1' })
    const budi = await newTeacher(a, [branch], { name: 'Budi', employeeNo: 'G-2' })
    const { today, year, month } = await currentMonth(a)
    const put = (teacher: number, body: unknown) => a.put(`/api/bimbel/attendance/${teacher}?cabang=${branch}`, body)
    await withSql(sql => sql.exec("INSERT INTO bimbel_attendance (teacher_id, branch_id, date, check_in_at, check_out_at, status, method) VALUES (?, ?, '2024-03-04', '2024-03-04T00:00:00.000Z', '2024-03-04T03:00:00.000Z', 'hadir', 'manual')", ani.id, branch))
    await put(ani.id, { date: today, status: 'hadir', checkIn: '08:00', checkOut: '12:00' })
    await put(budi.id, { date: today, status: 'sakit' })
    const week = await json<WeekSummary>(await a.get(`/api/bimbel/attendance/week?cabang=${branch}`))
    expect(week.days).toHaveLength(7)
    expect(week.days.at(-1)).toEqual({ date: today, hadir: 1, izin: 0, sakit: 1, alpa: 0 })
    expect(week.days.slice(0, 6).every(day => day.hadir + day.izin + day.sakit + day.alpa === 0)).toBe(true)
    const rows = (await json<{ rows: MonthRow[] }>(await a.get(`/api/bimbel/attendance/month?cabang=${branch}&bulan=${year}-${String(month).padStart(2, '0')}`))).rows
    expect(rows).toEqual([
      { teacherId: ani.id, name: 'Ani', hadir: 1, izin: 0, sakit: 0, alpa: 0, averageHours: 4 },
      { teacherId: budi.id, name: 'Budi', hadir: 0, izin: 0, sakit: 1, alpa: 0, averageHours: null },
    ])
    expect((await json<{ rows: MonthRow[] }>(await a.get(`/api/bimbel/attendance/month?cabang=${branch}&bulan=2024-03`))).rows[0]).toMatchObject({ hadir: 1, averageHours: 3 })
    const cookie = await newStaff(a, 'admin-x', await newBranch(a, 'XXX'))
    expect((await a.get(`/api/bimbel/attendance/week?cabang=${branch}`, cookie)).status).toBe(404)
    expect((await a.get('/api/bimbel/attendance/month', (await a.member('guru')).cookie)).status).toBe(403)
  })

  it('shows a teacher only their own history and month totals', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const ani = await newTeacher(a, [branch], { name: 'Ani', employeeNo: 'G-1' })
    const budi = await newTeacher(a, [branch], { name: 'Budi', employeeNo: 'G-2' })
    const guru = await teacherSession(a, ani.id, 'ani')
    const { today, year, month } = await currentMonth(a)
    const put = (teacher: number, body: unknown) => a.put(`/api/bimbel/attendance/${teacher}?cabang=${branch}`, body)
    await put(ani.id, { date: today, status: 'hadir', checkIn: '08:00', checkOut: '10:30' })
    await put(budi.id, { date: today, status: 'alpa' })
    const mine = await json<MyAttendance>(await a.get('/api/bimbel/me/attendance', guru))
    expect(mine.todayDate).toBe(today)
    expect(mine.today).toMatchObject({ status: 'hadir', checkIn: '08.00', checkOut: '10.30', method: 'manual', branchName: 'Cabang AAA' })
    expect(mine.totals).toEqual({ hadir: 1, izin: 0, sakit: 0, alpa: 0, hours: 2.5 })
    expect(mine.days).toHaveLength(1)
    expect((await json<MyAttendance>(await a.get(`/api/bimbel/me/attendance?bulan=${year - 1}-${String(month).padStart(2, '0')}`, guru))).days).toEqual([])
    expect((await a.get('/api/bimbel/me/attendance')).status).toBe(403)
  })
})
