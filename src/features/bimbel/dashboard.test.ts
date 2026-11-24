import { describe, expect, it } from 'vitest'
import type { BranchDashboard, CentralDashboard, TeacherDashboard, ReceiptSummary } from './contract'
import { api, currentMonth, insertTariff, json, newBranch, newStaff, newStudent, newTeacher, pay, teacherSession, withSql } from './test-support'

type A = Awaited<ReturnType<typeof api>>
const get = async <T,>(a: A, query = '', cookie = a.admin) => json<T>(await a.get(`/api/bimbel/dashboard${query}`, cookie))

async function seeded() {
  const a = await api()
  const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
  await insertTariff('SD', 1, 6, 100000)
  const amir = await newTeacher(a, [one], { name: 'Amir', employeeNo: 'G-1', levels: ['SD'] })
  const bela = await newTeacher(a, [one], { name: 'Bela', employeeNo: 'G-2', levels: ['SD'] })
  const s1 = await newStudent(a, one, { name: 'Satu', fee: 50000 })
  const s2 = await newStudent(a, one, { name: 'Dua', fee: 0 })
  await newStudent(a, one, { name: 'Tiga', fee: 0 })
  await newStudent(a, two, { name: 'Di B', fee: 20000 })
  await a.put(`/api/bimbel/students/${s1.id}/teacher`, { teacherId: amir.id })
  await a.put(`/api/bimbel/students/${s2.id}/teacher`, { teacherId: amir.id })
  return { a, one, two, amir, bela, s1, s2 }
}

describe('central dashboard', () => {
  it('gives each branch its card and a six-month chart, and warns about missing tariffs', async () => {
    const { a, one, two, s1 } = await seeded()
    const billId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_bills WHERE student_id = ?', s1.id).one().id)
    await pay(a, s1.id, [{ billId, amount: 100000 }])
    await a.post(`/api/bimbel/cash?cabang=${one}`, { date: (await currentMonth(a)).today, type: 'keluar', category: 'Listrik', amount: 30000, note: '' })
    await a.post(`/api/bimbel/bills/generate?cabang=${one}`, { year: 2026, month: 1 })
    const data = await get<CentralDashboard>(a)
    expect(data.kind).toBe('central')
    const [first, second] = data.cards
    expect(first).toMatchObject({ branchId: one, name: 'Cabang AAA', students: 3, unassigned: 1, teachers: 2, slotsUsed: 2, slotsTotal: 12, income: 150000, expense: 30000, overdueStudents: 3, overdueAmount: 300000 })
    expect(second).toMatchObject({ branchId: two, students: 1, unassigned: 1, teachers: 0, slotsTotal: 0, income: 20000, expense: 0, overdueStudents: 0 })
    expect(first!.scheduledToday).toBe(2)
    expect(data.chart).toHaveLength(6)
    const { year, month } = await currentMonth(a)
    expect(data.chart.at(-1)).toEqual({ year, month, income: 170000, expense: 30000 })
    expect(data.chart.slice(0, 5).every(point => point.income === 0 && point.expense === 0)).toBe(true)
    expect(data.missingTariffLevels).toEqual(['TK', 'SMP', 'SMA'])
  })

  it('leaves a voided payment out of the figures', async () => {
    const { a, s1 } = await seeded()
    const billId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_bills WHERE student_id = ?', s1.id).one().id)
    const receipt = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, s1.id, [{ billId, amount: 100000 }]))).receipts[0]!
    await a.post(`/api/bimbel/receipts/${receipt.id}/void`, { reason: 'Salah' })
    expect((await get<CentralDashboard>(a)).cards[0]!.income).toBe(50000)
  })
})

describe('branch dashboard', () => {
  it('shows students without a teacher, teachers with room, today’s sessions, attendance and this month’s bills', async () => {
    const { a, one, amir, bela, s1 } = await seeded()
    const { today } = await currentMonth(a)
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7
    const days = (await json<{ weekdays: number[] }>(await a.get('/api/bimbel/defaults'))).weekdays
    if (!days.includes(weekday)) await a.put('/api/bimbel/lesson-days', { weekdays: [...days, weekday] })
    await a.post(`/api/bimbel/sessions?cabang=${one}`, { teacherId: amir.id, studentId: s1.id, weekday, startMin: 16 * 60, endMin: 17 * 60 })
    await a.put(`/api/bimbel/attendance/${bela.id}?cabang=${one}`, { date: today, status: 'hadir', checkIn: '08:00' })
    const billId = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_bills WHERE student_id = ?', s1.id).one().id)
    await pay(a, s1.id, [{ billId, amount: 40000 }])
    const data = await get<BranchDashboard>(a, `?cabang=${one}`)
    expect(data).toMatchObject({ kind: 'branch', branchId: one, branchName: 'Cabang AAA' })
    expect(data.unassignedStudents.map(item => item.name)).toEqual(['Tiga'])
    expect(data.freeTeachers.map(item => [item.name, item.used])).toEqual([['Bela', 0], ['Amir', 2]])
    expect(data.todaySessions).toMatchObject([{ teacherName: 'Amir', studentName: 'Satu', startMin: 960, endMin: 1020 }])
    expect(data.attendance).toMatchObject({ scheduled: 1, arrived: 1, left: 0, notYet: 1 })
    expect(data.bills).toEqual({ count: 3, amount: 300000, paid: 40000, lunas: 0, sebagian: 1, belum: 2, batal: 0 })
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
    expect((await get<BranchDashboard>(a, '', cookie)).missingTariffLevels).toEqual([])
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
