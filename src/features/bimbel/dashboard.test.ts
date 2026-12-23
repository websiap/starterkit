import { describe, expect, it } from 'vitest'
import type { BranchDashboard, CentralDashboard, TeacherDashboard } from './contract'
import { api, currentMonth, json, linesOf, newBranch, newProgram, newStaff, newStudent, newTeacher, paid, teacherSession, withSql } from './test-support'

type A = Awaited<ReturnType<typeof api>>
const get = async <T,>(a: A, query = '', cookie = a.admin) => json<T>(await a.get(`/api/bimbel/dashboard${query}`, cookie))

async function seeded() {
  const a = await api()
  const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
  const programId = (await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 100000 }])).id
  const amir = await newTeacher(a, [one], { name: 'Amir', employeeNo: 'G-1', levels: ['SD'] })
  const bela = await newTeacher(a, [one], { name: 'Bela', employeeNo: 'G-2', levels: ['SD'] })
  const s1 = await newStudent(a, one, { name: 'Satu', programId })
  const s2 = await newStudent(a, one, { name: 'Dua', programId })
  await newStudent(a, one, { name: 'Tiga', programId })
  await newStudent(a, two, { name: 'Di B', programId })
  await a.put(`/api/bimbel/students/${s1.id}/teacher`, { teacherId: amir.id })
  await a.put(`/api/bimbel/students/${s2.id}/teacher`, { teacherId: amir.id })
  return { a, one, two, amir, bela, s1, s2, invoice: (await linesOf(s1.id))[0]!.invoice }
}

describe('central dashboard', () => {
  it('gives each branch its card and a six-month chart, and names the fees without a price', async () => {
    const { a, one, two, s1, invoice } = await seeded()
    await paid(a, s1.id, [[invoice, 100000]])
    const { today, year, month } = await currentMonth(a)
    await a.post(`/api/bimbel/cash?cabang=${one}`, { date: today, type: 'keluar', category: 'Listrik', amount: 30000, note: '' })
    // Two of the three invoices of branch one fell due yesterday; the third is paid.
    await withSql(sql => sql.exec("UPDATE bimbel_invoices SET due_on = date(?, '-1 day') WHERE branch_id = ?", today, one))
    // Reguler comes with the migration, its monthly fee without a price.
    await newStudent(a, two, { name: 'Tanpa harga', programId: 1 })
    const data = await get<CentralDashboard>(a)
    expect(data.kind).toBe('central')
    const [first, second] = data.cards
    expect(first).toMatchObject({ branchId: one, name: 'Cabang AAA', students: 3, unassigned: 1, teachers: 2, slotsUsed: 2, slotsTotal: 12, income: 100000, expense: 30000, overdueStudents: 2, overdueAmount: 200000 })
    expect(second).toMatchObject({ branchId: two, students: 2, unassigned: 2, teachers: 0, slotsTotal: 0, income: 0, expense: 0, overdueStudents: 0 })
    expect(first!.scheduledToday).toBe(2)
    expect(data.chart).toHaveLength(6)
    expect(data.chart.at(-1)).toEqual({ year, month, income: 100000, expense: 30000 })
    expect(data.chart.slice(0, 5).every(point => point.income === 0 && point.expense === 0)).toBe(true)
    expect(data.unpriced).toMatchObject([{ studentName: 'Tanpa harga', feeName: 'SPP', grade: 3 }])
    expect((await get<BranchDashboard>(a, `?cabang=${one}`)).unpriced).toEqual([])
    expect((await get<BranchDashboard>(a, `?cabang=${two}`)).unpriced).toHaveLength(1)
    expect((await get<BranchDashboard>(a, '', await newStaff(a, 'admin-b', two))).unpriced).toEqual([])
  })

  it('leaves a voided payment out of the figures', async () => {
    const { a, s1, invoice } = await seeded()
    await paid(a, s1.id, [[invoice, 40000]])
    const receipt = await paid(a, s1.id, [[invoice, 60000]])
    await a.post(`/api/bimbel/receipts/${receipt.id}/void`, { reason: 'Salah' })
    expect((await get<CentralDashboard>(a)).cards[0]!.income).toBe(40000)
  })
})

describe('branch dashboard', () => {
  it('shows students without a teacher, teachers with room, today’s sessions, attendance and this month’s invoices', async () => {
    const { a, one, amir, bela, s1, invoice } = await seeded()
    const { today } = await currentMonth(a)
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7
    const days = (await json<{ weekdays: number[] }>(await a.get('/api/bimbel/defaults'))).weekdays
    if (!days.includes(weekday)) await a.put('/api/bimbel/lesson-days', { weekdays: [...days, weekday] })
    await a.post(`/api/bimbel/sessions?cabang=${one}`, { teacherId: amir.id, studentId: s1.id, weekday, startMin: 16 * 60, endMin: 17 * 60 })
    await a.put(`/api/bimbel/attendance/${bela.id}?cabang=${one}`, { date: today, status: 'hadir', checkIn: '08:00' })
    await paid(a, s1.id, [[invoice, 40000]])
    const data = await get<BranchDashboard>(a, `?cabang=${one}`)
    expect(data).toMatchObject({ kind: 'branch', branchId: one, branchName: 'Cabang AAA' })
    expect(data.unassignedStudents.map(item => item.name)).toEqual(['Tiga'])
    expect(data.freeTeachers.map(item => [item.name, item.used])).toEqual([['Bela', 0], ['Amir', 2]])
    expect(data.todaySessions).toMatchObject([{ teacherName: 'Amir', studentName: 'Satu', startMin: 960, endMin: 1020 }])
    expect(data.attendance).toMatchObject({ scheduled: 1, arrived: 1, left: 0, notYet: 1 })
    expect(data.invoices).toEqual({ count: 3, billed: 300000, paid: 40000, lunas: 0, sebagian: 1, belum_bayar: 2, batal: 0 })
    expect(data.card.students).toBe(3)
  })

  it('gives a branch admin their own branch and refuses another', async () => {
    const { a, one, two } = await seeded()
    const cookie = await newStaff(a, 'admin-a', one)
    expect(await get<BranchDashboard>(a, '', cookie)).toMatchObject({ kind: 'branch', branchId: one })
    expect(await get<BranchDashboard>(a, `?cabang=${one}`, cookie)).toMatchObject({ kind: 'branch', branchId: one })
    expect((await a.get(`/api/bimbel/dashboard?cabang=${two}`, cookie)).status).toBe(404)
    expect((await a.get('/api/bimbel/dashboard?cabang=abc')).status).toBe(400)
    expect((await a.get('/api/bimbel/dashboard?cabang=999')).status).toBe(404)
  })
})

describe('teacher dashboard', () => {
  it('shows only the teacher’s own day and refuses an unlinked account', async () => {
    const { a, one, amir } = await seeded()
    const guru = await teacherSession(a, amir.id, 'amir')
    const { today } = await currentMonth(a)
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7
    const days = (await json<{ weekdays: number[] }>(await a.get('/api/bimbel/defaults'))).weekdays
    if (!days.includes(weekday)) await a.put('/api/bimbel/lesson-days', { weekdays: [...days, weekday] })
    await a.post(`/api/bimbel/sessions?cabang=${one}`, { teacherId: amir.id, weekday, startMin: 15 * 60, endMin: 16 * 60 })
    const data = await get<TeacherDashboard>(a, '', guru)
    expect(data).toMatchObject({ kind: 'teacher', todayDate: today, students: 2, today: null })
    expect(data.sessions).toMatchObject([{ branchName: 'Cabang AAA', startMin: 900, endMin: 960 }])
    expect(JSON.stringify(data)).not.toContain('Cabang BBB')
    expect((await a.get('/api/bimbel/dashboard', (await a.member('nobody')).cookie)).status).toBe(403)
    expect((await a.get('/api/bimbel/dashboard', '')).status).toBe(401)
  })
})
