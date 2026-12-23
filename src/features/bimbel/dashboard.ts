import { actorOf, allow, scopeBranch, waitingSum } from './access'
import { quota } from './assignment'
import { branchCounts, myAttendance, todaySummary } from './attendance'
import { businessToday } from './defaults'
import { isError, levelOf, type BimbelError, type BranchCard, type BranchDashboard, type CentralDashboard, type Dashboard, type InvoiceStatus, type MonthPoint, type TeacherDashboard } from './contract'
import { STATUS_SQL } from './invoices'
import { unpriced } from './programs'
import { monthOf, weekdayOf, yearOf } from './time'

// What the home page shows each role (SPEC 2): every figure is computed on the server from the actor's own reach.

const monthStart = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`
const nextMonthStart = (year: number, month: number) => monthStart(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1)

function card(sql: SqlStorage, branch: { id: number; name: string; code: string; active: number }, year: number, month: number, limit: number, today: string): BranchCard {
  const count = (where: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM bimbel_students s WHERE s.branch_id = ? AND s.status = 'aktif' AND s.archived_at IS NULL ${where}`, branch.id).one().n
  const teachers = sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_teacher_branches tb JOIN bimbel_teachers t ON t.id = tb.teacher_id AND t.active = 1 WHERE tb.branch_id = ?', branch.id).one().n
  const money = sql.exec<{ income: number; expense: number }>(`SELECT coalesce(sum(CASE WHEN type = 'masuk' THEN amount END), 0) AS income, coalesce(sum(CASE WHEN type = 'keluar' THEN amount END), 0) AS expense
    FROM bimbel_cash WHERE branch_id = ? AND voided_at IS NULL AND date >= ? AND date < ?`, branch.id, monthStart(year, month), nextMonthStart(year, month)).one()
  const overdue = sql.exec<{ students: number; amount: number }>(`SELECT count(DISTINCT x.student_id) AS students, coalesce(sum(x.owed), 0) AS amount FROM bimbel_invoices x JOIN bimbel_students s ON s.id = x.student_id
    WHERE x.branch_id = ? AND x.owed > 0 AND x.due_on < ? AND s.archived_at IS NULL`, branch.id, today).one()
  const attendance = branchCounts(sql, branch.id)
  const unassigned = count('AND s.teacher_id IS NULL')
  const students = count('')
  return {
    branchId: branch.id, name: branch.name, code: branch.code, active: branch.active === 1, students, unassigned, teachers,
    slotsUsed: students - unassigned, slotsTotal: teachers * limit, income: money.income, expense: money.expense,
    overdueStudents: overdue.students, overdueAmount: overdue.amount, scheduledToday: attendance.scheduled, arrivedToday: attendance.arrived,
  }
}

function chart(sql: SqlStorage, branchId: number | null, year: number, month: number): MonthPoint[] {
  const points: MonthPoint[] = []
  for (let back = 5; back >= 0; back--) {
    const index = year * 12 + month - 1 - back
    points.push({ year: Math.floor(index / 12), month: (index % 12) + 1, income: 0, expense: 0 })
  }
  const from = monthStart(points[0]!.year, points[0]!.month)
  const rows = sql.exec<{ ym: string; type: string; total: number }>(`SELECT substr(date, 1, 7) AS ym, type, sum(amount) AS total FROM bimbel_cash WHERE voided_at IS NULL AND date >= ? AND date < ? ${branchId ? 'AND branch_id = ?' : ''}
    GROUP BY ym, type`, from, nextMonthStart(year, month), ...(branchId ? [branchId] : [])).toArray()
  for (const row of rows) {
    const point = points.find(item => `${item.year}-${String(item.month).padStart(2, '0')}` === row.ym)
    if (point) point[row.type === 'masuk' ? 'income' : 'expense'] = row.total
  }
  return points
}

export function dashboard(sql: SqlStorage, userId: number, branchId: number | null): Dashboard | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat', 'cabang', 'guru')
  if (denied) return denied
  const today = businessToday(sql)
  const year = yearOf(today); const month = monthOf(today)
  const limit = quota(sql)

  if (actor.role === 'guru') {
    const mine = myAttendance(sql, userId, null)
    if (isError(mine)) return mine
    const sessions = sql.exec<{ id: number; start_min: number; end_min: number; branch_name: string; student_name: string | null }>(
      `SELECT x.id, x.start_min, x.end_min, b.name AS branch_name, s.name AS student_name FROM bimbel_sessions x JOIN bimbel_branches b ON b.id = x.branch_id LEFT JOIN bimbel_students s ON s.id = x.student_id
       WHERE x.teacher_id = ? AND x.weekday = ? ORDER BY x.start_min`, actor.teacherId, weekdayOf(today)).toArray()
    const students = sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE teacher_id = ? AND status = 'aktif' AND archived_at IS NULL", actor.teacherId).one().n
    return { kind: 'teacher', today: mine.today, todayDate: today, students, sessions: sessions.map(row => ({ id: row.id, startMin: row.start_min, endMin: row.end_min, branchName: row.branch_name, studentName: row.student_name })) } satisfies TeacherDashboard
  }

  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  if (!scope.branch) {
    const branches = sql.exec<{ id: number; name: string; code: string; active: number }>('SELECT id, name, code, active FROM bimbel_branches ORDER BY active DESC, name COLLATE NOCASE').toArray()
    return { kind: 'central', month: { year, month }, cards: branches.map(branch => card(sql, branch, year, month, limit, today)), chart: chart(sql, null, year, month), unpriced: unpriced(sql, null), waiting: waitingSum(sql, null) } satisfies CentralDashboard
  }

  const branch = scope.branch
  const summary = todaySummary(sql, userId, branch.id)
  if (isError(summary)) return summary
  const invoices = sql.exec<{ status: InvoiceStatus; n: number; billed: number; paid: number }>(`SELECT ${STATUS_SQL} AS status, count(*) AS n, sum(x.paid + x.owed) AS billed, sum(x.paid) AS paid FROM bimbel_invoices x
    WHERE x.branch_id = ? AND x.due_on >= ? AND x.due_on < ? GROUP BY 1`, branch.id, monthStart(year, month), nextMonthStart(year, month)).toArray()
  const withStatus = (status: InvoiceStatus) => invoices.find(row => row.status === status)?.n ?? 0
  const teachers = sql.exec<{ id: number; name: string }>(`SELECT t.id, t.name FROM bimbel_teachers t JOIN bimbel_teacher_branches tb ON tb.teacher_id = t.id AND tb.branch_id = ? WHERE t.active = 1 ORDER BY t.name COLLATE NOCASE`, branch.id).toArray()
  const load = new Map(sql.exec<{ teacher_id: number; n: number }>("SELECT teacher_id, count(*) AS n FROM bimbel_students WHERE teacher_id IS NOT NULL AND status = 'aktif' AND archived_at IS NULL GROUP BY teacher_id").toArray().map(row => [row.teacher_id, row.n]))
  return {
    kind: 'branch', branchId: branch.id, branchName: branch.name, month: { year, month },
    card: card(sql, { id: branch.id, name: branch.name, code: branch.code, active: branch.active }, year, month, limit, today),
    unassignedStudents: sql.exec<{ id: number; name: string; grade: number }>("SELECT id, name, grade FROM bimbel_students WHERE branch_id = ? AND teacher_id IS NULL AND status = 'aktif' AND archived_at IS NULL ORDER BY name COLLATE NOCASE LIMIT 8", branch.id).toArray().map(row => ({ ...row, level: levelOf(row.grade) })),
    freeTeachers: teachers.map(teacher => ({ id: teacher.id, name: teacher.name, used: load.get(teacher.id) ?? 0, quota: limit })).filter(teacher => teacher.used < limit).sort((a, b) => (b.quota - b.used) - (a.quota - a.used) || a.name.localeCompare(b.name)).slice(0, 8),
    todaySessions: sql.exec<{ id: number; start_min: number; end_min: number; teacher_name: string; student_name: string | null }>(
      `SELECT x.id, x.start_min, x.end_min, t.name AS teacher_name, s.name AS student_name FROM bimbel_sessions x JOIN bimbel_teachers t ON t.id = x.teacher_id LEFT JOIN bimbel_students s ON s.id = x.student_id
       WHERE x.branch_id = ? AND x.weekday = ? ORDER BY x.start_min, t.name COLLATE NOCASE`, branch.id, weekdayOf(today)).toArray().map(row => ({ id: row.id, startMin: row.start_min, endMin: row.end_min, teacherName: row.teacher_name, studentName: row.student_name })),
    attendance: { scheduled: summary.counts.scheduled, arrived: summary.counts.arrived, left: summary.counts.left, teachingNow: summary.counts.teachingNow, notYet: summary.counts.notYet },
    invoices: {
      count: invoices.reduce((sum, row) => sum + row.n, 0), billed: invoices.filter(row => row.status !== 'batal').reduce((sum, row) => sum + row.billed, 0), paid: invoices.reduce((sum, row) => sum + row.paid, 0),
      lunas: withStatus('lunas'), sebagian: withStatus('sebagian'), belum_bayar: withStatus('belum_bayar'), batal: withStatus('batal'),
    },
    unpriced: actor.role === 'pusat' ? unpriced(sql, branch.id) : [],
    waiting: waitingSum(sql, branch.id),
  } satisfies BranchDashboard
}
