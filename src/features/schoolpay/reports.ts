import { allow, today } from './access'
import {
  isError, MONTH_NAMES, monthLabel, notFound, schoolOrder, SCHOOL_MONTHS,
  type Arrears, type ArrearsClass, type ArrearsItem, type ArrearsStudent, type CashItem, type CashRow, type DailyCash, type Dashboard, type SavingsBalanceClass, type SavingsBalanceRow, type SavingsBalances, type SavingsGroup, type StudentStatus, type SchoolpayError, type SetupStatus,
} from './contract'
import { uninvoicedCount } from './invoices'
import { activeYearId } from './masters'
import { pendingCount } from './portal'
import { nextYearStatus, yearStatus } from './preparation'
import { schoolYearStart } from './time'

// Reports (SPEC 10): daily cash per cashier and method, arrears per class and student up to a month, savings
// balances per class, and the dashboard. The transaction list is `listTransactions` in cashier.ts.

/** A month's place in school order inside SQL (July = 0 … June = 11). */
const ORDER = (column: string) => `((${column} + 5) % 12)`

/**
 * Setoran kasir for a day: payments in cash or transfer (a refund counts out) and savings deposits and withdrawals at
 * the counter, per cashier and method, without voided records. Paying from savings and moving credit move no money.
 * A kasir sees only their own.
 */
export function dailyCash(sql: SqlStorage, userId: number, date: string | null): DailyCash | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const day = date ?? today(sql)
  const mine = actor.role === 'kasir' ? ' AND x.recorded_by = ?' : ''
  const values = actor.role === 'kasir' ? [day, actor.userId, day, actor.userId] : [day, day]
  const rows = sql.exec<{ cashier_id: number | null; cashier: string | null; method: string; kind: 'cash' | 'transfer'; source: 'pembayaran' | 'tabungan'; count: number; in_amount: number; out_amount: number }>(`
    SELECT x.recorded_by AS cashier_id, u.username AS cashier, m.name AS method, m.kind AS kind, 'pembayaran' AS source, count(*) AS count,
      coalesce(sum(CASE WHEN x.total > 0 THEN x.total ELSE 0 END), 0) AS in_amount, coalesce(sum(CASE WHEN x.total < 0 THEN -x.total ELSE 0 END), 0) AS out_amount
    FROM schoolpay_transactions x JOIN schoolpay_methods m ON m.id = x.method_id LEFT JOIN users u ON u.id = x.recorded_by
    WHERE x.date = ? AND x.voided_at IS NULL AND m.kind IN ('cash', 'transfer')${mine} GROUP BY x.recorded_by, m.id
    UNION ALL
    SELECT x.recorded_by, u.username, m.name, m.kind, 'tabungan', count(*),
      coalesce(sum(CASE WHEN x.type = 'deposit' THEN x.amount ELSE 0 END), 0), coalesce(sum(CASE WHEN x.type = 'withdrawal' THEN x.amount ELSE 0 END), 0)
    FROM schoolpay_savings x JOIN schoolpay_methods m ON m.id = x.method_id LEFT JOIN users u ON u.id = x.recorded_by
    WHERE x.date = ? AND x.voided_at IS NULL AND x.transaction_id IS NULL AND m.kind IN ('cash', 'transfer')${mine} GROUP BY x.recorded_by, m.id
    ORDER BY cashier, method, source`, ...values).toArray()
  const list: CashRow[] = rows.map(row => ({ cashierId: row.cashier_id, cashier: row.cashier ?? '(akun dihapus)', method: row.method, kind: row.kind, source: row.source, count: row.count, in: row.in_amount, out: row.out_amount }))
  return { date: day, rows: list, in: list.reduce((sum, row) => sum + row.in, 0), out: list.reduce((sum, row) => sum + row.out, 0), items: cashItems(sql, day, mine, actor.userId) }
}

/** The day's payments and counter savings entries in cash or transfer, voided ones included, for the printed list. */
function cashItems(sql: SqlStorage, day: string, mine: string, userId: number): CashItem[] {
  const values = mine ? [day, userId, day, userId] : [day, day]
  type Row = { source: CashItem['source']; id: number; number: string; student_name: string; nis: string; method: string; kind: CashItem['kind']; cashier: string | null; amount: number; voided_at: string | null; void_reason: string | null; what: string | null }
  return sql.exec<Row>(`
    SELECT 'pembayaran' AS source, x.id, x.number, s.name AS student_name, s.nis, m.name AS method, m.kind, u.username AS cashier, x.total AS amount, x.voided_at, x.void_reason,
      (SELECT group_concat(t.name || CASE WHEN l.month IS NULL THEN '' ELSE ' ' || substr('JanFebMarAprMeiJunJulAguSepOktNovDes', l.month * 3 - 2, 3) END, ', ')
        FROM schoolpay_transaction_lines tl JOIN schoolpay_invoice_lines l ON l.id = tl.line_id JOIN schoolpay_invoices i ON i.id = l.invoice_id
        JOIN schoolpay_payment_types t ON t.id = i.type_id WHERE tl.transaction_id = x.id) AS what
    FROM schoolpay_transactions x JOIN schoolpay_students s ON s.id = x.student_id JOIN schoolpay_methods m ON m.id = x.method_id LEFT JOIN users u ON u.id = x.recorded_by
    WHERE x.date = ? AND m.kind IN ('cash', 'transfer')${mine}
    UNION ALL
    SELECT 'tabungan', x.id, x.number, s.name, s.nis, m.name, m.kind, u.username, CASE x.type WHEN 'deposit' THEN x.amount ELSE -x.amount END, x.voided_at, x.void_reason,
      CASE x.type WHEN 'deposit' THEN 'Setor tabungan' ELSE 'Tarik tabungan' END
    FROM schoolpay_savings x JOIN schoolpay_students s ON s.id = x.student_id JOIN schoolpay_methods m ON m.id = x.method_id LEFT JOIN users u ON u.id = x.recorded_by
    WHERE x.date = ? AND x.transaction_id IS NULL AND m.kind IN ('cash', 'transfer')${mine}
    ORDER BY number`, ...values).toArray().map(row => ({
    source: row.source, id: row.id, number: row.number, studentName: row.student_name, nis: row.nis, method: row.method, kind: row.kind, cashier: row.cashier ?? '(akun dihapus)',
    amount: row.amount, voided: row.voided_at !== null, voidReason: row.void_reason, what: row.what ?? '',
  }))
}

/** Net cash of a day's rows (in minus out, cash methods only). */
const cashOf = (cash: DailyCash | SchoolpayError) => isError(cash) ? 0 : cash.rows.filter(row => row.kind === 'cash').reduce((sum, row) => sum + row.in - row.out, 0)

const yearOf = (sql: SqlStorage, yearId: number | null) => {
  const id = yearId ?? activeYearId(sql)
  return id === null ? null : sql.exec<{ id: number; name: string; start_year: number }>('SELECT id, name, start_year FROM schoolpay_academic_years WHERE id = ?', id).toArray()[0] ?? null
}

/** The month arrears count up to by default: this month while inside the year, else its last month (June). */
function defaultMonth(sql: SqlStorage, startYear: number): number {
  const now = today(sql)
  return schoolYearStart(now) === startYear ? Number(now.slice(5, 7)) : 6
}

/** What is left on lines of a year's invoices (not cancelled), monthly lines up to `month` and one-time lines; students not archived. */
function arrearsOf(sql: SqlStorage, yearId: number, month: number, classId: number | null) {
  const where = classId === null ? '' : classId === 0 ? ' AND e.class_id IS NULL' : ' AND e.class_id = ?'
  return sql.exec<{ student_id: number; name: string; nis: string; guardian_phone: string; class_id: number | null; class_name: string | null; type_name: string; month: number | null; start_year: number; remaining: number; paid: number }>(`
    SELECT s.id AS student_id, s.name, s.nis, s.guardian_phone, c.id AS class_id, c.name AS class_name, t.name AS type_name, l.month, y.start_year, l.tariff - l.paid AS remaining, l.paid
    FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_payment_types t ON t.id = i.type_id
    JOIN schoolpay_academic_years y ON y.id = t.year_id JOIN schoolpay_students s ON s.id = i.student_id
    LEFT JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = t.year_id LEFT JOIN schoolpay_classes c ON c.id = e.class_id
    WHERE t.year_id = ? AND i.cancelled_at IS NULL AND s.archived_at IS NULL AND l.tariff > l.paid
      AND (l.month IS NULL OR ${ORDER('l.month')} <= ?)${where}
    ORDER BY c.grade, c.name COLLATE NOCASE, s.name COLLATE NOCASE, t.sort, t.name, ${ORDER('coalesce(l.month, 7)')}`, yearId, schoolOrder(month), ...(classId ? [classId] : [])).toArray()
}

/** `Okt–Des` for consecutive months, joined with commas otherwise. */
function monthRuns(months: number[]): string {
  const short = (m: number) => MONTH_NAMES[m]!.slice(0, 3)
  const sorted = [...months].sort((a, b) => schoolOrder(a) - schoolOrder(b))
  const runs: number[][] = []
  for (const m of sorted) {
    const last = runs.at(-1)
    if (last && schoolOrder(m) === schoolOrder(last.at(-1)!) + 1) last.push(m)
    else runs.push([m])
  }
  return runs.map(run => run.length === 1 ? short(run[0]!) : `${short(run[0]!)}–${short(run.at(-1)!)}`).join(', ')
}

/** Tunggakan of a year up to a month (`month` 1–12; this month by default), per class and per student; `classId` 0 = without a class. */
export function arrears(sql: SqlStorage, userId: number, yearId: number | null, month: number | null, classId: number | null): Arrears | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const year = yearOf(sql, yearId)
  if (!year) return yearId === null ? { yearId: null, yearName: '', month: 6, monthLabel: '', classes: [], students: [], amount: 0, uninvoiced: 0 } : notFound('Tahun ajaran')
  const upTo = month !== null && SCHOOL_MONTHS.includes(month) ? month : defaultMonth(sql, year.start_year)
  const rows = arrearsOf(sql, year.id, upTo, classId)
  type Part = { months: number[]; count: number; amount: number; partial: boolean; once: boolean }
  const students = new Map<number, Omit<ArrearsStudent, 'items' | 'detail'> & { parts: Map<string, Part> }>()
  for (const row of rows) {
    let student = students.get(row.student_id)
    if (!student) students.set(row.student_id, student = { studentId: row.student_id, name: row.name, nis: row.nis, guardianPhone: row.guardian_phone, className: row.class_name, classId: row.class_id, lines: 0, amount: 0, parts: new Map() })
    student.lines++
    student.amount += row.remaining
    const part = student.parts.get(row.type_name) ?? { months: [], count: 0, amount: 0, partial: false, once: row.month === null }
    if (row.month !== null) part.months.push(row.month)
    part.count++
    part.amount += row.remaining
    part.partial ||= row.month === null && row.paid > 0
    student.parts.set(row.type_name, part)
  }
  const list: ArrearsStudent[] = [...students.values()].map(({ parts, ...student }) => {
    const items: ArrearsItem[] = [...parts].map(([typeName, part]) => ({ typeName, months: part.once ? null : monthRuns(part.months), count: part.count, amount: part.amount, partial: part.partial }))
    return { ...student, items, detail: items.map(item => item.months ? `${item.typeName}: ${item.months}` : item.typeName).join('; ') }
  })
  const classes = new Map<string, ArrearsClass>()
  for (const student of list) {
    const key = String(student.classId ?? 0)
    const entry = classes.get(key) ?? { classId: student.classId, className: student.className ?? 'Tanpa kelas', students: 0, amount: 0 }
    entry.students++
    entry.amount += student.amount
    classes.set(key, entry)
  }
  return { yearId: year.id, yearName: year.name, month: upTo, monthLabel: monthLabel(upTo, year.start_year), classes: [...classes.values()], students: list, amount: list.reduce((sum, s) => sum + s.amount, 0), uninvoiced: uninvoicedCount(sql, year.id) }
}

/** Savings balances of students not archived, grouped by their class in the active year; only balances above 0. */
export function savingsBalances(sql: SqlStorage, userId: number): SavingsBalances | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  // Every balance above 0, archived students included, so the total is the dashboard's.
  const rows = sql.exec<{ id: number; name: string; nis: string; status: StudentStatus; archived: number; class_id: number | null; class_name: string | null; grade: number | null; last_class: string | null; balance: number }>(`
    SELECT s.id, s.name, s.nis, s.status, s.archived_at IS NOT NULL AS archived, c.id AS class_id, c.name AS class_name, c.grade,
      (SELECT lc.name || ' ' || ly.name FROM schoolpay_enrollments le JOIN schoolpay_classes lc ON lc.id = le.class_id JOIN schoolpay_academic_years ly ON ly.id = le.year_id
        WHERE le.student_id = s.id ORDER BY ly.start_year DESC LIMIT 1) AS last_class,
      sum(CASE v.type WHEN 'deposit' THEN v.amount ELSE -v.amount END) AS balance
    FROM schoolpay_savings v JOIN schoolpay_students s ON s.id = v.student_id
    LEFT JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ? LEFT JOIN schoolpay_classes c ON c.id = e.class_id
    WHERE v.voided_at IS NULL GROUP BY s.id HAVING balance > 0`, activeYearId(sql) ?? 0).toArray()
  const groupOf = (row: typeof rows[number]): SavingsGroup =>
    row.archived ? 'arsip' : row.status !== 'aktif' ? row.status : row.class_id !== null ? 'kelas' : 'tanpa'
  const ORDER: SavingsGroup[] = ['kelas', 'tanpa', 'lulus', 'keluar', 'arsip']
  const listed = rows.map(row => ({ row, group: groupOf(row) })).sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group)
    || (a.row.grade ?? 0) - (b.row.grade ?? 0) || (a.row.class_name ?? '').localeCompare(b.row.class_name ?? '') || a.row.name.localeCompare(b.row.name))
  const keyOf = (row: typeof rows[number], group: SavingsGroup) => group === 'kelas' ? `c${row.class_id}` : group
  const students: SavingsBalanceRow[] = listed.map(({ row, group }) => ({
    groupKey: keyOf(row, group), studentId: row.id, name: row.name, nis: row.nis, className: group === 'kelas' ? row.class_name : null, balance: row.balance, group, status: row.status,
    lastClass: group === 'kelas' ? null : row.last_class,
  }))
  const LABEL: Record<Exclude<SavingsGroup, 'kelas'>, string> = { tanpa: 'Tanpa kelas', lulus: 'Lulus, belum diambil', keluar: 'Keluar, belum diambil', arsip: 'Diarsipkan' }
  const classes = new Map<string, SavingsBalanceClass>()
  for (const { row, group } of listed) {
    const key = keyOf(row, group)
    const entry = classes.get(key) ?? { key, classId: group === 'kelas' ? row.class_id : null, className: group === 'kelas' ? row.class_name! : LABEL[group], group, students: 0, balance: 0 }
    entry.students++
    entry.balance += row.balance
    classes.set(key, entry)
  }
  return { classes: [...classes.values()], students, balance: students.reduce((sum, s) => sum + s.balance, 0) }
}

/** Beranda: money received today and this month (payments in cash or transfer, net of refunds), arrears up to this month, savings. A kasir's income is their own. */
export function dashboard(sql: SqlStorage, userId: number): Dashboard | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const day = today(sql)
  const mine = actor.role === 'kasir' ? ' AND x.recorded_by = ?' : ''
  const income = (from: string) => sql.exec<{ total: number; count: number }>(`SELECT coalesce(sum(x.total), 0) AS total, count(*) AS count FROM schoolpay_transactions x
    JOIN schoolpay_methods m ON m.id = x.method_id WHERE x.voided_at IS NULL AND m.kind IN ('cash', 'transfer') AND x.date BETWEEN ? AND ?${mine}`,
    from, day, ...(actor.role === 'kasir' ? [actor.userId] : [])).one()
  const todays = income(day)
  const year = yearOf(sql, null)
  const owed = year ? arrears(sql, userId, year.id, null, null) : null
  const savings = sql.exec<{ b: number }>(`SELECT coalesce(sum(CASE type WHEN 'deposit' THEN amount ELSE -amount END), 0) AS b FROM schoolpay_savings WHERE voided_at IS NULL`).one().b
  const admin = actor.role === 'bendahara'
  return {
    overpaid: admin ? overpaidTotal(sql) : { students: 0, amount: 0 },
    nextYear: admin && year && day >= `${year.start_year + 1}-01-01` ? nextYearStatus(sql, year.start_year, day) : null,
    setup: admin ? setupStatus(sql, year?.start_year ?? null) : null,
    today: day, cashToday: cashOf(dailyCash(sql, userId, day)), incomeToday: todays.total, transactionsToday: todays.count, incomeMonth: income(`${day.slice(0, 7)}-01`).total,
    arrears: owed && !isError(owed) ? owed.amount : 0, arrearsMonthLabel: owed && !isError(owed) ? owed.monthLabel : '', savings, pendingRequests: pendingCount(sql), uninvoiced: admin && year ? uninvoicedCount(sql, year.id) : 0,
  }
}

/**
 * The first-use steps, until the active year has classes, types and students and a first payment is recorded; null after
 * that for good (a student invoiced late is Beranda's ordinary "belum ditagih" task).
 */
function setupStatus(sql: SqlStorage, activeStart: number | null): SetupStatus | null {
  const count = (query: string) => sql.exec<{ n: number }>(query).one().n
  const transactions = count('SELECT count(*) AS n FROM schoolpay_transactions')
  const year = activeStart === null ? { id: null, name: '', classes: 0, types: 0, students: 0, uninvoiced: 0, late: false } : yearStatus(sql, activeStart, false)
  if (year.classes > 0 && year.types > 0 && year.students > 0 && transactions > 0) return null
  return {
    year, transactions,
    transferMethods: count("SELECT count(*) AS n FROM schoolpay_methods WHERE kind = 'transfer' AND active = 1"),
    cashiers: count('SELECT count(*) AS n FROM schoolpay_staff'),
  }
}

/** Overpaid lines ("lebih bayar") still to resolve: invoices not cancelled, students not archived. */
function overpaidTotal(sql: SqlStorage): { students: number; amount: number } {
  return sql.exec<{ students: number; amount: number }>(`SELECT count(DISTINCT i.student_id) AS students, coalesce(sum(l.paid - l.tariff), 0) AS amount
    FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_students s ON s.id = i.student_id
    WHERE i.cancelled_at IS NULL AND l.paid > l.tariff AND s.archived_at IS NULL`).one()
}
