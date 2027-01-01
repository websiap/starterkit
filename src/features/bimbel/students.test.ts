import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { PromotionPreview, Registered, Student, StudentChange } from './contract'
import { addMonths } from './periods'
import { api, billed, currentMonth, enrollIn, insertTeacher, json, linesOf, newBranch, newProgram, newStaff, newStudent, run as runMonth, studentBody, withSql } from './test-support'

const list = async (a: Awaited<ReturnType<typeof api>>, query = '', cookie = a.admin) => json<ListPage<Student>>(await a.get(`/api/bimbel/students${query}`, cookie))
const names = (page: ListPage<Student>) => page.items.map(student => student.name)

describe('registering a student (TC-04, TC-05)', () => {
  const items = [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 250000 }] as const

  it('saves the student in the admin’s branch with the program, its invoices and, when paid at once, the receipt', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    await newBranch(a, 'MLG')
    const program = await newProgram(a, 'Bulanan', [...items])
    const cookie = await newStaff(a, 'admin-sby', branch)
    const response = await a.post('/api/bimbel/students', studentBody({ parentPhone: '0812-3456-7890', programId: program.id, discount: 40000, payNow: true }), cookie)
    expect(response.status).toBe(201)
    const { student, notices, receipt } = await json<Registered>(response)
    expect(student).toMatchObject({ branchId: branch, name: 'Budi Santoso', grade: 3, level: 'SD', status: 'aktif', parentPhone: '6281234567890', teacherId: null })
    expect(notices).toEqual([])
    expect(receipt).toMatchObject({ amount: 60000 })
    expect((await linesOf(student.id)).map(line => [line.description.split(' ')[0], line.amount])).toEqual([['Pendaftaran', 60000], ['SPP', 250000]])
    expect(await withSql(sql => sql.exec('SELECT type, category, amount, source, source_id FROM bimbel_cash').toArray())).toEqual([{ type: 'masuk', category: 'Pendaftaran', amount: 60000, source: 'pembayaran', source_id: receipt!.id }])
  })

  it('TC-19: a failing program saves nothing, the student included; without one only the student is saved', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const elsewhere = await newProgram(a, 'Privat', [...items], await newBranch(a, 'MLG'))
    const program = await newProgram(a, 'Bulanan', [...items])
    const register = (over: Record<string, unknown>) => a.post(`/api/bimbel/students?cabang=${branch}`, studentBody(over))
    expect(await json(await register({ programId: program.id, discount: 100001 }))).toMatchObject({ error: 'Diskon melebihi biaya pendaftaran.' })
    expect((await register({ programId: elsewhere.id })).status).toBe(404)
    expect(await json(await register({ programId: undefined }))).toMatchObject({ errors: { programId: 'Pilih program.' } })
    expect((await list(a)).total).toBe(0)
    expect(await json(await register({ programId: null }))).toMatchObject({ student: { status: 'aktif' }, invoices: 0, receipt: null, notices: [] })
    expect((await list(a)).total).toBe(1)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_enrollments').toArray().length)).toBe(0)
  })

  it('answers 400 with a message per field and saves nothing when required fields are missing', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const response = await a.post(`/api/bimbel/students?cabang=${branch}`, { name: '', birthDate: '2015-02-30', parentName: '', parentPhone: '12', grade: 13 })
    expect(response.status).toBe(400)
    const body = await json<{ error: string; errors: Record<string, string> }>(response)
    expect(Object.keys(body.errors).sort()).toEqual(['birthDate', 'grade', 'name', 'parentName', 'parentPhone'])
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_students').toArray().length)).toBe(0)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_cash').toArray().length)).toBe(0)
  })

  it('needs a branch for the central admin, refuses a deactivated branch and a teacher', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    expect((await a.post('/api/bimbel/students', studentBody())).status).toBe(400)
    expect((await a.post('/api/bimbel/students?cabang=999', studentBody())).status).toBe(404)
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'SBY', name: 'SBY', active: false })
    expect((await a.post(`/api/bimbel/students?cabang=${branch}`, studentBody())).status).toBe(409)
    const guru = await a.member('guru')
    expect((await a.post('/api/bimbel/students', studentBody(), guru.cookie)).status).toBe(403)
    expect((await a.get('/api/bimbel/students', guru.cookie)).status).toBe(403)
    const nobody = await a.member('nobody')
    expect((await a.get('/api/bimbel/students', nobody.cookie)).status).toBe(403)
  })
})

describe('students list and branch isolation', () => {
  it('filters by search, level, grade, status, teacher and the archive, and sorts', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const teacher = await insertTeacher('Bu Guru', ['SD', 'SMP'], [branch])
    const ani = await newStudent(a, branch, { name: 'Ani', grade: 0 })
    const budi = await newStudent(a, branch, { name: 'Budi', grade: 3 })
    const citra = await newStudent(a, branch, { name: 'Citra', grade: 8 })
    const dodi = await newStudent(a, branch, { name: 'Dodi', grade: 11 })
    await withSql(sql => sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id IN (?, ?)', teacher, budi.id, citra.id))
    await a.post(`/api/bimbel/students/${dodi.id}/status`, { status: 'cuti' })
    await a.post(`/api/bimbel/students/${ani.id}/archive`, { archived: true })

    expect(names(await list(a, `?cabang=${branch}`))).toEqual(['Budi', 'Citra', 'Dodi'])
    expect(names(await list(a, `?cabang=${branch}&arsip=1`))).toEqual(['Ani'])
    expect(names(await list(a, `?cabang=${branch}&q=bu`))).toEqual(['Budi'])
    expect(names(await list(a, `?cabang=${branch}&level=smp,sma`))).toEqual(['Citra', 'Dodi'])
    expect(names(await list(a, `?cabang=${branch}&grade=3`))).toEqual(['Budi'])
    expect(names(await list(a, `?cabang=${branch}&status=cuti`))).toEqual(['Dodi'])
    expect(names(await list(a, `?cabang=${branch}&guru=none`))).toEqual(['Dodi'])
    expect(names(await list(a, `?cabang=${branch}&guru=any`))).toEqual(['Budi', 'Citra'])
    expect(names(await list(a, `?cabang=${branch}&guru=${teacher}`))).toEqual(['Budi', 'Citra'])
    expect(names(await list(a, `?cabang=${branch}&sort=-grade`))).toEqual(['Dodi', 'Citra', 'Budi'])
    expect((await list(a)).total).toBe(3)
  })

  it('shows a branch admin only their branch, and another branch’s student answers 404', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    const mine = await newStudent(a, one, { name: 'Milik A' })
    const theirs = await newStudent(a, two, { name: 'Milik B' })
    expect(names(await list(a, '', cookie))).toEqual(['Milik A'])
    expect((await a.get(`/api/bimbel/students?cabang=${two}`, cookie)).status).toBe(404)
    expect((await a.get(`/api/bimbel/students/${mine.id}`, cookie)).status).toBe(200)
    for (const [method, path, body] of [
      ['GET', `/api/bimbel/students/${theirs.id}`, undefined],
      ['PUT', `/api/bimbel/students/${theirs.id}`, studentBody()],
      ['POST', `/api/bimbel/students/${theirs.id}/status`, { status: 'cuti' }],
      ['POST', `/api/bimbel/students/${theirs.id}/archive`, { archived: true }],
    ] as const) {
      const response = method === 'GET' ? await a.get(path, cookie) : method === 'PUT' ? await a.put(path, body, cookie) : await a.post(path, body, cookie)
      expect(response.status, `${method} ${path}`).toBe(404)
    }
    expect((await a.get('/api/bimbel/students/abc')).status).toBe(400)
    expect((await a.get('/api/bimbel/students/999')).status).toBe(404)
  })
})

describe('status, grade and archive (SPEC 4.2)', () => {
  it('keeps the teacher on leave, frees them and the sessions on leaving, and checks the quota on return', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const teacher = await insertTeacher('Bu Guru', ['SD'], [branch])
    const student = await newStudent(a, branch, { name: 'Budi' })
    await withSql((sql) => {
      sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id = ?', teacher, student.id)
      sql.exec('INSERT INTO bimbel_sessions (branch_id, teacher_id, student_id, weekday, start_min, end_min) VALUES (?, ?, ?, 1, 900, 960)', branch, teacher, student.id)
    })
    const leave = await json<StudentChange>(await a.post(`/api/bimbel/students/${student.id}/status`, { status: 'cuti' }))
    expect(leave.student).toMatchObject({ status: 'cuti', teacherId: teacher })

    // Six other students fill the quota while Budi is on leave.
    for (let i = 0; i < 6; i++) {
      const other = await newStudent(a, branch, { name: `Siswa ${i}` })
      await withSql(sql => sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id = ?', teacher, other.id))
    }
    const back = await json<StudentChange>(await a.post(`/api/bimbel/students/${student.id}/status`, { status: 'aktif' }))
    expect(back.student.teacherId).toBeNull()
    expect(back.notices[0]).toContain('Kuota guru Bu Guru sudah penuh (6 siswa aktif)')
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_sessions').toArray().length)).toBe(0)

    const other = await newStudent(a, branch, { name: 'Pindah' })
    await withSql((sql) => {
      sql.exec('UPDATE bimbel_students SET teacher_id = NULL WHERE id = (SELECT id FROM bimbel_students WHERE name = ?)', 'Siswa 0')
      sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id = ?', teacher, other.id)
      sql.exec('INSERT INTO bimbel_sessions (branch_id, teacher_id, student_id, weekday, start_min, end_min) VALUES (?, ?, ?, 2, 900, 960)', branch, teacher, other.id)
    })
    const left = await json<StudentChange>(await a.post(`/api/bimbel/students/${other.id}/status`, { status: 'keluar' }))
    expect(left.student).toMatchObject({ status: 'keluar', teacherId: null })
    expect(left.notices[0]).toContain('Guru dilepas')
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_sessions').toArray().length)).toBe(0)
    expect((await a.post(`/api/bimbel/students/${other.id}/status`, { status: 'libur' })).status).toBe(400)
  })

  it('ends the programs of a student who leaves: later unpaid months are voided, instalments stay unless waived', async () => {
    const { a, branch, student, invoice } = await billed()
    const ym = (await currentMonth(a)).today.slice(0, 7)
    // Keep the instalment off day 28 so it never collides with SPP's dueDay 31 clamped to 28 February in non-leap years.
    const course = await newProgram(a, 'Paket', [{ name: 'Paket', planType: 'installment', params: { count: 3, dueDay: 15 }, amount: 900000 }])
    const other = await newStudent(a, branch, { name: 'Ani', programId: course.id, startOn: `${ym}-01` })
    await enrollIn(a, student.id, course.id, { startOn: `${ym}-01` })
    await runMonth(addMonths(ym, 1))
    const leave = async (id: number, waive: boolean) => (await json<StudentChange>(await a.post(`/api/bimbel/students/${id}/status`, { status: 'keluar', waive }))).notices
    expect(await leave(student.id, false)).toEqual(['1 tagihan yang belum dibayar dibatalkan.'])
    expect((await linesOf(student.id)).filter(line => line.voided).map(line => line.key)).toEqual([addMonths(ym, 1)])
    expect((await linesOf(student.id)).find(line => line.invoice === invoice)).toMatchObject({ owed: 250000 })
    const issued = (await linesOf(other.id)).length
    expect(await leave(other.id, true)).toEqual([`${issued} tagihan yang belum dibayar dibatalkan.`])
    expect(await withSql(sql => sql.exec("SELECT DISTINCT status FROM bimbel_enrollments").toArray())).toEqual([{ status: 'berhenti' }])
    // Back again, the student is not enrolled by itself.
    await a.post(`/api/bimbel/students/${student.id}/status`, { status: 'aktif' })
    expect(await runMonth(addMonths(ym, 2))).toMatchObject({ created: 1 }) // the third instalment, still owed
  })

  it('drops a teacher who does not teach the new grade’s level', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const teacher = await insertTeacher('Bu SD', ['SD'], [branch])
    const student = await newStudent(a, branch, { grade: 6 })
    await withSql(sql => sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id = ?', teacher, student.id))
    const same = await json<StudentChange>(await a.put(`/api/bimbel/students/${student.id}`, studentBody({ grade: 5 })))
    expect(same.student.teacherId).toBe(teacher)
    const moved = await json<StudentChange>(await a.put(`/api/bimbel/students/${student.id}`, studentBody({ grade: 7 })))
    expect(moved.student).toMatchObject({ grade: 7, level: 'SMP', teacherId: null })
    expect(moved.notices[0]).toContain('tidak mengajar jenjang SMP')
  })

  it('archives and restores without deleting, and audits both', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const student = await newStudent(a, branch)
    expect((await json<StudentChange>(await a.post(`/api/bimbel/students/${student.id}/archive`, { archived: true }))).student.archived).toBe(true)
    expect((await list(a, `?cabang=${branch}`)).total).toBe(0)
    expect((await json<StudentChange>(await a.post(`/api/bimbel/students/${student.id}/archive`, { archived: false }))).student.archived).toBe(false)
    expect((await list(a, `?cabang=${branch}`)).total).toBe(1)
    expect(await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action LIKE 'Siswa%' ORDER BY id").toArray().map(row => row.action))).toEqual(['Siswa diarsipkan', 'Siswa dipulihkan'])
    expect((await a.post(`/api/bimbel/students/${student.id}/archive`, { archived: 'ya' })).status).toBe(400)
  })
})

describe('yearly promotion (SPEC 4.3)', () => {
  const run = (a: Awaited<ReturnType<typeof api>>, branch: number | null, ids: unknown, cookie = a.admin) =>
    a.post(`/api/bimbel/students/promotion${branch ? `?cabang=${branch}` : ''}`, { studentIds: ids }, cookie)

  async function school() {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const other = await newBranch(a, 'MLG')
    const teacher = await insertTeacher('Bu SD', ['SD'], [branch])
    const sixth = await newStudent(a, branch, { name: 'Kelas 6', grade: 6 })
    const third = await newStudent(a, branch, { name: 'Kelas 3', grade: 3 })
    const twelfth = await newStudent(a, branch, { name: 'Kelas 12', grade: 12 })
    const leave = await newStudent(a, branch, { name: 'Cuti', grade: 4 })
    const elsewhere = await newStudent(a, other, { name: 'Cabang lain', grade: 4 })
    await withSql(sql => sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id IN (?, ?, ?)', teacher, sixth.id, third.id, twelfth.id))
    await a.post(`/api/bimbel/students/${leave.id}/status`, { status: 'cuti' })
    return { a, branch, other, teacher, sixth, third, twelfth, leave, elsewhere }
  }
  const gradeOf = async (a: Awaited<ReturnType<typeof api>>, id: number) => (await json<Student>(await a.get(`/api/bimbel/students/${id}`)))

  it('lists the active students to choose from, with what would happen to each, and changes nothing', async () => {
    const { a, branch, sixth, third, twelfth, leave } = await school()
    const preview = await json<PromotionPreview>(await a.get(`/api/bimbel/students/promotion?cabang=${branch}`))
    expect(preview.students.map(student => student.name)).toEqual(['Kelas 12', 'Kelas 6', 'Kelas 3'])
    expect(preview.students.find(student => student.id === twelfth.id)).toMatchObject({ nextGrade: null, losesTeacher: true, teacherName: 'Bu SD' })
    expect(preview.students.find(student => student.id === sixth.id)).toMatchObject({ grade: 6, nextGrade: 7, losesTeacher: true })
    expect(preview.students.find(student => student.id === third.id)).toMatchObject({ nextGrade: 4, losesTeacher: false })
    expect(preview).toMatchObject({ onLeave: 1, alreadyPromoted: 0 })
    expect(preview.students.map(student => student.id)).not.toContain(leave.id)
    expect((await gradeOf(a, third.id)).grade).toBe(3)
    expect((await a.get('/api/bimbel/students/promotion')).status).toBe(400)
  })

  it('promotes only the students the admin picked: grade up, grade 12 graduates, a teacher who does not teach the new level is dropped', async () => {
    const { a, branch, teacher, sixth, third, twelfth, leave, elsewhere } = await school()
    const response = await run(a, branch, [sixth.id, twelfth.id])
    expect(response.status).toBe(200)
    expect(await json(response)).toMatchObject({ promoted: 1, graduated: 1, unassigned: 2, skipped: [] })
    expect(await gradeOf(a, sixth.id)).toMatchObject({ grade: 7, teacherId: null })
    expect(await gradeOf(a, twelfth.id)).toMatchObject({ status: 'keluar', teacherId: null })
    // Not picked: nothing changes. On leave and in another branch: untouched too.
    expect(await gradeOf(a, third.id)).toMatchObject({ grade: 3, teacherId: teacher })
    expect(await gradeOf(a, leave.id)).toMatchObject({ grade: 4, status: 'cuti' })
    expect((await gradeOf(a, elsewhere.id)).grade).toBe(4)
    const after = await json<PromotionPreview>(await a.get(`/api/bimbel/students/promotion?cabang=${branch}`))
    expect(after.students.map(student => student.name)).toEqual(['Kelas 3'])
    expect(after.alreadyPromoted).toBe(2)
    expect(await withSql(sql => sql.exec<{ promoted: number; graduated: number; unassigned: number }>('SELECT promoted, graduated, unassigned FROM bimbel_promotions').one())).toEqual({ promoted: 1, graduated: 1, unassigned: 2 })
    expect(await withSql(sql => sql.exec("SELECT detail FROM bimbel_audit WHERE action = 'Kenaikan kelas'").one().detail)).toContain('"picked":2')
  })

  it('TC-20: moves no price with the grade, and ends the program of who graduates as `selesai`', async () => {
    const { a, branch, third, twelfth } = await school()
    const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', amount: 100000 }])
    for (const student of [third, twelfth]) await enrollIn(a, student.id, program.id)
    await run(a, branch, [third.id, twelfth.id])
    expect(await withSql(sql => sql.exec('SELECT e.student_id, e.status, f.amount FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id ORDER BY e.id').toArray())).toEqual([
      { student_id: third.id, status: 'aktif', amount: 100000 }, { student_id: twelfth.id, status: 'selesai', amount: 100000 },
    ])
  })

  it('can be run again for the ones left out, but a student moves only once per school year', async () => {
    const { a, branch, third, sixth } = await school()
    expect((await run(a, branch, [sixth.id])).status).toBe(200)
    const again = await run(a, branch, [sixth.id, third.id])
    expect(again.status).toBe(200)
    const body = await json<{ promoted: number; skipped: { studentId: number; message: string }[] }>(again)
    expect(body.promoted).toBe(1)
    expect(body.skipped).toHaveLength(1)
    expect(body.skipped[0]).toMatchObject({ studentId: sixth.id })
    expect(body.skipped[0]!.message).toContain('Sudah naik kelas')
    expect((await gradeOf(a, sixth.id)).grade).toBe(7)
    expect((await gradeOf(a, third.id)).grade).toBe(4)
    expect(await withSql(sql => sql.exec<{ promoted: number }>('SELECT promoted FROM bimbel_promotions').one().promoted)).toBe(2)
  })

  it('refuses an empty choice, skips students that do not qualify, and writes nothing for a bad request', async () => {
    const { a, branch, other, leave, elsewhere, third } = await school()
    for (const ids of [[], undefined, 'semua', [0], [1.5], ['abc']]) expect((await run(a, branch, ids)).status, JSON.stringify(ids)).toBe(400)
    const skipped = await json<{ promoted: number; skipped: { studentId: number; name: string; message: string }[] }>(await run(a, branch, [leave.id, elsewhere.id, 99999]))
    expect(skipped.promoted).toBe(0)
    expect(skipped.skipped.map(item => item.message)).toEqual(['Siswa tidak aktif (cuti, keluar, atau diarsipkan).', 'Siswa tidak ditemukan di cabang ini.', 'Siswa tidak ditemukan di cabang ini.'])
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_promotions').toArray().length)).toBe(0)
    expect((await gradeOf(a, elsewhere.id)).grade).toBe(4)
    expect((await gradeOf(a, third.id)).grade).toBe(3)
    // Another branch promotes its own students independently.
    expect((await run(a, other, [elsewhere.id])).status).toBe(200)
    expect((await gradeOf(a, elsewhere.id)).grade).toBe(5)
  })

  it('is refused for a branch admin in another branch and for a teacher', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    const mine = await newStudent(a, one, { grade: 2 })
    const theirs = await newStudent(a, two, { name: 'Milik B', grade: 2 })
    expect((await run(a, two, [theirs.id], cookie)).status).toBe(404)
    expect((await a.get(`/api/bimbel/students/promotion?cabang=${two}`, cookie)).status).toBe(404)
    expect((await run(a, null, [mine.id], cookie)).status).toBe(200)
    expect((await run(a, null, [theirs.id], cookie)).status).toBe(200) // own branch by default: the other branch's student is skipped
    expect((await gradeOf(a, theirs.id)).grade).toBe(2)
    const guru = await a.member('guru')
    expect((await run(a, null, [mine.id], guru.cookie)).status).toBe(403)
    expect((await a.get('/api/bimbel/students/promotion', guru.cookie)).status).toBe(403)
  })
})

describe('paste import', () => {
  const row = (over: Record<string, string> = {}) => ({ name: 'Rina', birthDate: '12/04/2014', parentName: 'Ibu Rina', parentPhone: '0812 3456 789', grade: 'Kelas 4', birthPlace: '', address: '', ...over })

  it('reports the issues per cell and saves all rows or none', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const bad = [row(), row({ name: '', grade: 'dua' })]
    const preview = await json<{ issues: { row: number; field: string }[] }>(await a.post(`/api/bimbel/students/import/preview?cabang=${branch}`, { records: bad }))
    expect(preview.issues.map(issue => [issue.row, issue.field]).sort()).toEqual([[1, 'grade'], [1, 'name']])
    expect((await a.post(`/api/bimbel/students/import?cabang=${branch}`, { records: bad })).status).toBe(400)
    expect((await list(a, `?cabang=${branch}`)).total).toBe(0)

    const good = await a.post(`/api/bimbel/students/import?cabang=${branch}`, { records: [row(), row({ name: 'Tono', grade: 'TK', birthDate: '2019-01-05' })], programId: null })
    expect(good.status).toBe(201)
    expect(await json(good)).toEqual({ created: 2, notices: [] })
    const page = await list(a, `?cabang=${branch}`)
    expect(page.items.map(student => [student.name, student.grade, student.birthDate])).toEqual([['Rina', 4, '2014-04-12'], ['Tono', 0, '2019-01-05']])
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_cash').toArray().length)).toBe(0)
    expect(await withSql(sql => sql.exec("SELECT detail FROM bimbel_audit WHERE action = 'Siswa diimpor'").one().detail)).toBe('{"count":2}')
    expect((await a.post(`/api/bimbel/students/import?cabang=${branch}`, { records: [] })).status).toBe(400)
  })

  it('enrolls the imported students without one-time fees or invoices; the next run bills them', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const program = await newProgram(a, 'Bulanan', [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 250000 }])
    const records = [row(), row({ name: 'Tono', grade: '7' })]
    const send = (body: Record<string, unknown>) => a.post(`/api/bimbel/students/import?cabang=${branch}`, { records, ...body })
    expect((await send({})).status).toBe(400) // the program is asked for, or refused on purpose with null
    expect((await send({ programId: 999 })).status).toBe(404)
    expect((await list(a)).total).toBe(0)
    const { today } = await currentMonth(a)
    expect(await json(await send({ programId: program.id, startOn: `${today.slice(0, 7)}-01` }))).toEqual({ created: 2, notices: [] })
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_invoices').toArray().length)).toBe(0)
    expect(await runMonth(today.slice(0, 7))).toEqual({ created: 2, existing: 0, noPrice: [] })
    for (const student of (await list(a)).items) expect((await linesOf(student.id)).map(line => [line.key, line.amount])).toEqual([[today.slice(0, 7), 250000]])
    expect(JSON.parse(await withSql(sql => sql.exec<{ detail: string }>("SELECT detail FROM bimbel_audit WHERE action = 'Siswa diimpor'").one().detail))).toEqual({ count: 2, program: 'Bulanan', startOn: `${today.slice(0, 7)}-01` })
  })
})
