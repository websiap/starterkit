import { describe, expect, it } from 'vitest'
import type { Session } from './contract'
import { api, json, newBranch, newStaff, newStudent, newTeacher, teacherSession, withSql } from './test-support'

type A = Awaited<ReturnType<typeof api>>
const at = (h: number, m = 0) => h * 60 + m
const slot = (teacherId: number, weekday: number, start: number, end: number, extra: Record<string, unknown> = {}) => ({ teacherId, weekday, startMin: start, endMin: end, ...extra })
const create = (a: A, branch: number, body: unknown, cookie = a.admin) => a.post(`/api/bimbel/sessions?cabang=${branch}`, body, cookie)
const list = async (a: A, query: string, cookie = a.admin) => json<{ items: Session[]; weekdays: number[] }>(await a.get(`/api/bimbel/sessions${query}`, cookie))

describe('creating sessions (TC-08)', () => {
  it('saves a session and lists it with names', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    const student = await newStudent(a, branch, { name: 'Budi' })
    const response = await create(a, branch, slot(teacher.id, 1, at(15), at(16, 30), { studentId: student.id }))
    expect(response.status).toBe(201)
    expect(await json<Session>(response)).toMatchObject({ branchName: 'Cabang AAA', teacherName: 'Bu Sari', studentName: 'Budi', weekday: 1, startMin: 900, endMin: 990 })
    const page = await list(a, `?cabang=${branch}`)
    expect(page.items).toHaveLength(1)
    expect(page.weekdays).toEqual([1, 2, 3, 4, 5, 6])
    expect((await list(a, `?cabang=${branch}&guru=999`)).items).toHaveLength(0)
  })

  it('refuses an overlapping session of the same teacher in another branch and names that branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const teacher = await newTeacher(a, [one, two])
    expect((await create(a, one, slot(teacher.id, 1, at(15), at(16, 30)))).status).toBe(201)
    const clash = await create(a, two, slot(teacher.id, 1, at(16), at(17)))
    expect(clash.status).toBe(409)
    expect((await json<{ error: string }>(clash)).error).toBe('Jadwal bentrok: Bu Sari sudah mengajar Senin 15.00–16.30 di Cabang AAA.')
    expect((await create(a, two, slot(teacher.id, 1, at(16, 30), at(17, 30)))).status).toBe(201) // touching ends are fine
    expect((await create(a, two, slot(teacher.id, 2, at(15), at(16)))).status).toBe(201) // another weekday
    expect((await create(a, two, slot(teacher.id, 1, at(14), at(15)))).status).toBe(201) // ends where the first starts
    expect((await create(a, one, slot(teacher.id, 1, at(15, 30), at(15, 45)))).status).toBe(409) // inside
  })

  it('refuses overlap for the same student, a student of another branch, an inactive one, and a teacher who does not teach there', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const first = await newTeacher(a, [one, two])
    const second = await newTeacher(a, [one], { employeeNo: 'G-2', name: 'Pak Dua' })
    const away = await newTeacher(a, [two], { employeeNo: 'G-3', name: 'Bu Lain' })
    const kid = await newStudent(a, one, { name: 'Anak' })
    const other = await newStudent(a, two, { name: 'Anak B' })
    expect((await create(a, one, slot(first.id, 3, at(9), at(10), { studentId: kid.id }))).status).toBe(201)
    const same = await create(a, one, slot(second.id, 3, at(9, 30), at(10, 30), { studentId: kid.id }))
    expect(same.status).toBe(409)
    expect((await json<{ error: string }>(same)).error).toBe('Jadwal bentrok: Anak sudah punya sesi Rabu 09.00–10.00.')
    expect((await create(a, one, slot(second.id, 3, at(9), at(10), { studentId: other.id }))).status).toBe(404)
    await a.post(`/api/bimbel/students/${kid.id}/status`, { status: 'cuti' })
    expect((await create(a, one, slot(second.id, 4, at(9), at(10), { studentId: kid.id }))).status).toBe(409)
    const wrongBranch = await create(a, one, slot(away.id, 3, at(11), at(12)))
    expect(wrongBranch.status).toBe(409)
    expect((await json<{ error: string }>(wrongBranch)).error).toBe('Guru Bu Lain tidak mengajar di cabang ini.')
    expect((await create(a, one, slot(999, 3, at(11), at(12)))).status).toBe(404)
  })

  it('validates the time range and the lesson days', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    expect((await create(a, branch, slot(teacher.id, 1, at(16), at(15)))).status).toBe(400)
    expect((await create(a, branch, slot(teacher.id, 1, at(5), at(7)))).status).toBe(400)
    expect((await create(a, branch, slot(teacher.id, 1, at(21), at(23)))).status).toBe(400)
    expect((await create(a, branch, slot(teacher.id, 8, at(9), at(10)))).status).toBe(400)
    const sunday = await create(a, branch, slot(teacher.id, 7, at(9), at(10)))
    expect(sunday.status).toBe(400)
    expect((await json<{ error: string }>(sunday)).error).toBe('Minggu bukan hari belajar.')
    expect((await a.put('/api/bimbel/lesson-days', { weekdays: [1, 2, 3, 4, 5, 6, 7] })).status).toBe(200)
    expect((await create(a, branch, slot(teacher.id, 7, at(9), at(10)))).status).toBe(201)
  })

  it('needs a branch for the central admin and refuses a deactivated branch', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    expect((await a.post('/api/bimbel/sessions', slot(teacher.id, 1, at(9), at(10)))).status).toBe(400)
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'AAA', name: 'A', active: false })
    expect((await create(a, branch, slot(teacher.id, 1, at(9), at(10)))).status).toBe(409)
  })
})

describe('moving and deleting', () => {
  it('moves a session without clashing with itself, and refuses a clash with another', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    const first = await json<Session>(await create(a, branch, slot(teacher.id, 1, at(9), at(10))))
    await create(a, branch, slot(teacher.id, 1, at(11), at(12)))
    expect((await a.put(`/api/bimbel/sessions/${first.id}`, slot(teacher.id, 1, at(9, 30), at(10, 30)))).status).toBe(200)
    expect((await a.put(`/api/bimbel/sessions/${first.id}`, slot(teacher.id, 1, at(10, 30), at(11, 30)))).status).toBe(409)
    expect((await a.put(`/api/bimbel/sessions/${first.id}`, slot(teacher.id, 2, at(10, 30), at(11, 30)))).status).toBe(200)
    expect((await a.del(`/api/bimbel/sessions/${first.id}`)).status).toBe(200)
    expect((await list(a, `?cabang=${branch}`)).items).toHaveLength(1)
    expect((await a.del(`/api/bimbel/sessions/${first.id}`)).status).toBe(404)
    expect((await a.put('/api/bimbel/sessions/abc', slot(teacher.id, 1, at(9), at(10)))).status).toBe(400)
  })
})

describe('branch isolation and the teacher’s view', () => {
  it('keeps a branch admin inside their branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    const mine = await newTeacher(a, [one], { employeeNo: 'G-1' })
    const theirs = await newTeacher(a, [two], { employeeNo: 'G-2', name: 'Guru B' })
    const inB = await json<Session>(await create(a, two, slot(theirs.id, 1, at(9), at(10))))
    expect((await create(a, one, slot(mine.id, 1, at(9), at(10)), cookie)).status).toBe(201)
    expect((await a.post('/api/bimbel/sessions', slot(mine.id, 2, at(9), at(10)), cookie)).status).toBe(201) // own branch by default
    expect((await create(a, two, slot(theirs.id, 3, at(9), at(10)), cookie)).status).toBe(404)
    expect((await list(a, '', cookie)).items.every(item => item.branchId === one)).toBe(true)
    expect((await a.get(`/api/bimbel/sessions?cabang=${two}`, cookie)).status).toBe(404)
    expect((await a.put(`/api/bimbel/sessions/${inB.id}`, slot(theirs.id, 4, at(9), at(10)), cookie)).status).toBe(404)
    expect((await a.del(`/api/bimbel/sessions/${inB.id}`, cookie)).status).toBe(404)
    expect((await a.put('/api/bimbel/lesson-days', { weekdays: [1] }, cookie)).status).toBe(403)
  })

  it('shows a teacher their own week across branches and nobody else’s', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const sari = await newTeacher(a, [one, two])
    const other = await newTeacher(a, [one], { employeeNo: 'G-2', name: 'Pak Dua' })
    const cookie = await teacherSession(a, sari.id, 'bu-sari')
    await create(a, one, slot(sari.id, 2, at(15), at(16)))
    await create(a, two, slot(sari.id, 1, at(9), at(10)))
    await create(a, one, slot(other.id, 1, at(9), at(10)))
    const mine = await json<{ items: Session[] }>(await a.get('/api/bimbel/me/schedule', cookie))
    expect(mine.items.map(item => [item.weekday, item.branchName])).toEqual([[1, 'Cabang BBB'], [2, 'Cabang AAA']])
    expect((await a.get('/api/bimbel/sessions', cookie)).status).toBe(403)
    expect((await a.post('/api/bimbel/sessions', slot(sari.id, 3, at(9), at(10)), cookie)).status).toBe(403)
    expect((await a.get('/api/bimbel/me/schedule')).status).toBe(403)
  })
})

describe('lesson days setting', () => {
  it('refuses to turn off a day that still has sessions and audits the change', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    await create(a, branch, slot(teacher.id, 6, at(9), at(10)))
    const refused = await a.put('/api/bimbel/lesson-days', { weekdays: [1, 2, 3, 4, 5] })
    expect(refused.status).toBe(409)
    expect((await json<{ error: string }>(refused)).error).toBe('Masih ada sesi di hari Sabtu. Pindahkan atau hapus sesinya dulu.')
    const sessions = await list(a, `?cabang=${branch}`)
    await a.del(`/api/bimbel/sessions/${sessions.items[0]!.id}`)
    expect((await json<{ weekdays: number[] }>(await a.put('/api/bimbel/lesson-days', { weekdays: [5, 3, 1, 2, 4] }))).weekdays).toEqual([1, 2, 3, 4, 5])
    expect((await list(a, `?cabang=${branch}`)).weekdays).toEqual([1, 2, 3, 4, 5])
    expect((await a.put('/api/bimbel/lesson-days', { weekdays: [] })).status).toBe(400)
    expect((await a.put('/api/bimbel/lesson-days', { weekdays: [0, 9] })).status).toBe(400)
    expect(await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action = 'Hari belajar diubah'").toArray().length)).toBe(1)
  })

  it('cannot be written through the starter’s settings API', async () => {
    const a = await api()
    const response = await a.put('/api/admin/settings/bimbel', { changes: { 'bimbel.weekdays': ['7'] } })
    expect(response.status).toBe(422)
    expect((await list(a, '')).weekdays).toEqual([1, 2, 3, 4, 5, 6])
  })
})
