import { expect, it } from 'vitest'
import { listBalances } from './balance'
import { generateFor, overdue } from './invoices'
import { issueLateFees } from './latefees'
import { recount, sessionReport } from './packages'
import { pay } from './payments'
import { addMonths } from './periods'
import { refillOffer } from './refills'
import { findRequest, sendBill } from './requests'
import { deleteLesson, lessonDay, lessonStrip, lessonStudents, saveLesson } from './student-attendance'
import { studentCard } from './students'
import { addDays, weekdayOf } from './time'
import { listTransfers, waitingInvoices } from './transfers'
import { api, currentMonth, newBranch, newProgram, setRules, withSql } from './test-support'

// Rows read and written (SPEC 6.19, TC-28): the Free Plan counts them per day, so a query that starts to scan a table is
// a fault even when its answer is right. The limits are twice the numbers of the SPEC.

type Counted<T> = { result: T; read: number; written: number; queries: { text: string; values: SqlStorageValue[] }[] }

/** Runs `work` on a storage that adds up what every statement read and wrote. */
function counted<T>(sql: SqlStorage, work: (sql: SqlStorage) => T): Counted<T> {
  const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
  const queries: Counted<T>['queries'] = []
  const counting = new Proxy(sql, {
    get(target, key) {
      if (key !== 'exec') return Reflect.get(target, key, target)
      return (text: string, ...values: SqlStorageValue[]) => {
        const cursor = target.exec(text, ...values)
        cursors.push(cursor); queries.push({ text, values })
        return cursor
      }
    },
  })
  const result = work(counting)
  return { result, read: cursors.reduce((sum, c) => sum + c.rowsRead, 0), written: cursors.reduce((sum, c) => sum + c.rowsWritten, 0), queries }
}

function within(name: string, count: Counted<unknown>, read: number, written: number) {
  expect(count.read, `${name}: rows read`).toBeLessThanOrEqual(2 * read)
  expect(count.written, `${name}: rows written`).toBeLessThanOrEqual(2 * written)
}

it('TC-28: a run, a repeated run, a payment and the overdue list stay within twice the rows of the SPEC, with a year of history', async () => {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 250000 }])
  const ym = (await currentMonth(a)).today.slice(0, 7)
  const admin = await withSql(sql => sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").one().id)
  const N = 100
  const [year, month] = [Number(ym.slice(0, 4)), Number(ym.slice(5))]

  await withSql((sql) => {
    for (let i = 1; i <= N; i++) {
      const student = sql.exec<{ id: number }>("INSERT INTO bimbel_students (branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on) VALUES (?, ?, '2015-01-01', 'Ibu', '6281234567890', 3, ?) RETURNING id", branch, `Siswa ${i}`, `${addMonths(ym, -12)}-01`).one().id
      const enrollment = sql.exec<{ id: number }>('INSERT INTO bimbel_enrollments (student_id, program_id, branch_id, start_on) VALUES (?, ?, ?, ?) RETURNING id', student, program.id, branch, `${addMonths(ym, -12)}-01`).one().id
      sql.exec("INSERT INTO bimbel_enrollment_fees (enrollment_id, fee_item_id, plan_type, params, amount) SELECT ?, id, plan_type, params, 250000 FROM bimbel_fee_items WHERE id = ?", enrollment, program.items.SPP!)
    }
    // A year of invoices, all paid but last month's.
    for (let back = 12; back >= 1; back--) {
      const past = addMonths(ym, -back)
      expect(generateFor(sql, null, Number(past.slice(0, 4)), Number(past.slice(5))).created).toBe(N)
      sql.exec("UPDATE bimbel_invoices SET due_on = ? WHERE due_on >= ?", `${past}-28`, `${ym}-01`)
      if (back > 1) sql.exec('UPDATE bimbel_invoices SET paid = total, owed = 0 WHERE owed > 0')
    }

    const first = counted(sql, s => generateFor(s, null, year, month))
    const again = counted(sql, s => generateFor(s, null, year, month))
    const list = counted(sql, s => overdue(s, admin, null))
    const invoice = sql.exec<{ id: number; student_id: number }>('SELECT id, student_id FROM bimbel_invoices WHERE owed > 0 ORDER BY id LIMIT 1').one()
    const payment = counted(sql, s => pay(s, admin, invoice.student_id, { payerName: 'Ibu', method: 'tunai', invoices: [{ invoiceId: invoice.id, amount: 250000 }] }))
    expect(first.result).toEqual({ created: N, existing: 0, noPrice: [] })
    within('a first run', first, N * 26, N * 11)
    expect(again.result).toEqual({ created: 0, existing: N, noPrice: [] })
    within('a repeated run', again, N * 8, 0)
    expect(list.result).toMatchObject({ items: { length: N } })
    within('the overdue list', list, N * 8, 0)
    expect(payment.result).toMatchObject({ amount: 250000 })
    within('a payment', payment, 46, 16)

    const plans = list.queries.filter(query => query.text.includes('bimbel_invoices')).map(query => sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${query.text}`, ...query.values).toArray().map(row => row.detail).join('\n'))
    expect(plans).toHaveLength(1)
    expect(plans[0]).toContain('bimbel_invoices_open')
    expect(plans[0]).not.toContain('SCAN')
  })
})

it('TC-34, TC-35: 1,000 students with a year of invoices: the late fee and the search for a code read what they need, not the tables', async () => {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const { today } = await currentMonth(a)
  await setRules(a, { verifyTransfers: true, lateFee: 10000, graceDays: 7 })
  await withSql((sql) => {
    const admin = sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").one().id
    sql.exec("UPDATE settings SET value = '\"2020-01-01\"' WHERE key = 'bimbel.lateFeeSince'")
    const upTo = (n: number) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n})`
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_students (id, branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on) SELECT i, ?, 'Siswa ' || i, '2015-01-01', 'Ibu', '6281234567890', 3, '2025-01-01' FROM n`, branch)
    // Twelve paid invoices each, and one that is ten days late for 300 of them, open for the others until next week.
    sql.exec(`${upTo(12_000)} INSERT INTO bimbel_invoices (number, branch_id, student_id, issued_on, due_on, total, paid, owed) SELECT 'P' || i, ?, 1 + i % 1000, '2025-06-01', '2025-06-30', 250000, 250000, 0 FROM n`, branch)
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, owed) SELECT 100000 + i, 'O' || i, ?, i, ?, iif(i <= 300, ?, ?), 250000, 250000 FROM n`, branch, today, addDays(today, -10), addDays(today, 7))
    sql.exec("INSERT INTO bimbel_invoice_lines (invoice_id, category, description, unit_price, amount) SELECT id, 'SPP', 'SPP', 250000, 250000 FROM bimbel_invoices")
    sql.exec('ANALYZE').toArray()

    const night = counted(sql, issueLateFees)
    const quiet = counted(sql, issueLateFees)
    expect([night.result, quiet.result]).toEqual([300, 0])

    // 999 students owe the same sum and got a code: the worst case for the search. The last one gets none.
    const sends = Array.from({ length: 999 }, (_, i) => counted(sql, s => sendBill(s, admin, i + 1, { invoices: [100001 + i] })))
    const last = counted(sql, s => sendBill(s, admin, 1000, { invoices: [101000] }))
    expect(last.result).toMatchObject({ code: null })
    const payable = sql.exec<{ payable: number }>('SELECT payable FROM bimbel_transfer_requests WHERE student_id = 500').one().payable
    const find = counted(sql, s => findRequest(s, admin, { amount: payable }))
    expect(find.result).toMatchObject({ found: { studentId: 500 } })
    const waiting = counted(sql, s => waitingInvoices(s)), list = counted(sql, s => listTransfers(s, admin, null))
    for (const count of [night, sends[998]!, find, waiting, list]) for (const query of count.queries.filter(query => /^\s*(SELECT|UPDATE)/.test(query.text))) {
      const plan = sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${query.text}`, ...query.values).toArray().map(row => row.detail)
      expect(plan.filter(step => /^SCAN (x|p|q|i|f|bimbel_)/.test(step) && !step.includes('USING')), query.text).toEqual([])
    }
    // A deposit and two uses for each student: the report of balances reads the ledger once.
    expect(pay(sql, admin, 1, { payerName: 'Ibu', method: 'tunai', invoices: [], received: 300000, toBalance: true })).toMatchObject({ amount: 300000 })
    sql.exec(`${upTo(999)} INSERT INTO bimbel_balance (student_id, branch_id, delta, kind, payment_id) SELECT 1 + i, branch_id, delta, kind, payment_id FROM n, bimbel_balance`)
    sql.exec(`${upTo(2000)} INSERT INTO bimbel_balance (student_id, branch_id, delta, kind) SELECT 1 + i % 1000, ?, -100000, 'pakai' FROM n`, branch)
    const balances = counted(sql, s => listBalances(s, admin, null))
    expect(balances.result).toMatchObject({ items: { length: 1000 } })
    within('the balances of 1,000 students', balances, 6_002, 0)
    within('300 late fees in one night', night, 300 * 23, 300 * 12)
    within('a night without new ones, 300 still late', quiet, 300 * 2, 0)
    within('the first bill sent', sends[0]!, 47, 10)
    within('a bill of a sum 998 others were sent', sends[998]!, 2_042, 10)
    within('finding a transfer', find, 14, 0)
  })
}, 60_000)

it('TC-37: 1,000 students with a year of attendance: a day, the days above it and a tap read what they show', async () => {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 250000 }])
  const { today } = await currentMonth(a)
  await withSql((sql) => {
    const admin = sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").one().id
    const upTo = (n: number) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n})`
    // 40 teachers with 25 students each; every student has a lesson a week, 200 on each of five days, today among them.
    sql.exec(`${upTo(40)} INSERT INTO users (id, username, password_hash, role, active) SELECT 1000 + i, 'guru' || i, 'x', 'member', 1 FROM n`)
    sql.exec(`${upTo(40)} INSERT INTO bimbel_teachers (id, name, active, user_id) SELECT i, 'Guru ' || i, 1, 1000 + i FROM n`)
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_students (id, branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on, teacher_id) SELECT i, ?, 'Siswa ' || i, '2015-01-01', 'Ibu', '6281234567890', 3, '2020-01-01', 1 + i % 40 FROM n`, branch)
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_enrollments (id, student_id, program_id, branch_id, start_on) SELECT i, i, ?, ?, '2020-01-01' FROM n`, program.id, branch)
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_sessions (branch_id, teacher_id, student_id, weekday, start_min, end_min) SELECT ?, 1 + i % 40, i, 1 + (? + i / 40 % 5) % 7, 480 + 60 * (i / 200), 540 + 60 * (i / 200) FROM n`, branch, weekdayOf(today) - 1)
    // A year, today not yet: 50 lessons each, seven days apart, on the student's own weekday.
    sql.exec(`${upTo(50)} INSERT INTO bimbel_student_attendance (branch_id, enrollment_id, date, start_min, status, teacher_id) SELECT ?, x.student_id, date(?, ((x.weekday - ? + 7) % 7 - 7 * i) || ' days'), x.start_min, 'hadir', x.teacher_id FROM n, bimbel_sessions x`, branch, today, weekdayOf(today))
    sql.exec('ANALYZE').toArray()

    const teacher = sql.exec<{ user_id: number }>('SELECT t.user_id FROM bimbel_sessions x JOIN bimbel_teachers t ON t.id = x.teacher_id WHERE x.weekday = ? LIMIT 1', weekdayOf(today)).one().user_id
    const day = counted(sql, s => lessonDay(s, admin, branch, null)), all = counted(sql, s => lessonDay(s, admin, null, null)), past = counted(sql, s => lessonDay(s, admin, branch, addDays(today, -7)))
    expect([day.result, past.result]).toMatchObject([{ rows: { length: 200 } }, { rows: { length: 200 } }])
    const strip = counted(sql, s => lessonStrip(s, admin, branch))
    const own = counted(sql, s => lessonDay(s, teacher, null, null)), ownStrip = counted(sql, s => lessonStrip(s, teacher, null))
    expect(own.result).toMatchObject({ rows: { length: 5 } })
    const pick = counted(sql, s => lessonStudents(s, admin, branch, today, 'siswa 99'))
    const row = (own.result as { rows: { enrollmentId: number; startMin: number }[] }).rows[0]!
    const body = { enrollmentId: row.enrollmentId, date: today, startMin: row.startMin, status: 'hadir' }
    const tap = counted(sql, s => saveLesson(s, teacher, body)), again = counted(sql, s => saveLesson(s, teacher, body))
    const saved = (tap.result as { rows: { lesson: { id: number } }[] }).rows[0]!.lesson.id
    const gone = counted(sql, s => deleteLesson(s, teacher, saved))
    // The same with seven session packages on every enrollment, six of them used up.
    sql.exec(`INSERT INTO bimbel_enrollment_fees (id, enrollment_id, fee_item_id, plan_type, params, amount) SELECT 10000 + id, id, ?, 'credit', '{"sessions":8,"expiresDays":60,"absentUses":false}', 480000 FROM bimbel_enrollments`, program.items.SPP!)
    for (let n = 1; n <= 7; n++) {
      sql.exec("INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, owed) SELECT ? * 10000 + id, 'P' || ? || '-' || id, ?, id, ?, ?, 0, 0 FROM bimbel_students", n, n, branch, today, today)
      sql.exec("INSERT INTO bimbel_invoice_lines (id, invoice_id, enrollment_fee_id, period_key, category, description, unit_price, amount, sessions) SELECT ? * 10000 + id, ? * 10000 + id, 10000 + id, 'topup-' || ?, 'Paket', 'Paket', 0, 0, 8 FROM bimbel_enrollments", n, n, n)
    }
    recount(sql, row.enrollmentId)
    sql.exec(`INSERT INTO bimbel_session_lots (line_id, enrollment_id, granted_on, expires_on, free) SELECT l.id, l.enrollment_fee_id - 10000, ?, ?, CASE l.period_key WHEN 'topup-7' THEN 6 ELSE 0 END FROM bimbel_invoice_lines l WHERE l.sessions IS NOT NULL AND l.enrollment_fee_id <> ?`, today, addDays(today, 60), 10000 + row.enrollmentId)
    sql.exec('ANALYZE').toArray()
    const packDay = counted(sql, s => lessonDay(s, admin, branch, null)), packTap = counted(sql, s => saveLesson(s, teacher, body))
    const packOffer = counted(sql, s => refillOffer(s, admin, row.enrollmentId))
    expect([packTap.result, packOffer.result]).toMatchObject([{ rows: [{ lesson: { effect: 'paket' } }] }, { number: 8 }])
    within('the day of a branch, 200 lessons', day, 1_700, 0)
    within('the same day, with packages', packDay, 5_000, 0)
    within('a tap of a student with seven packages and 50 lessons', packTap, 153, 9)
    within('an offer of the next package', packOffer, 53, 0)
    within('the same day in all branches', all, 2_900, 0)
    within('a day that is recorded', past, 2_900, 0)
    within('the eight days above it', strip, 3_000, 0)
    within('the day of a teacher', own, 270, 0)
    within('the eight days of a teacher', ownStrip, 100, 0)
    within('a tap', tap, 51, 5)
    within('the same tap again', again, 27, 0)
    for (const count of [packDay, packTap, packOffer, day, all, past, strip, own, ownStrip, tap, gone]) for (const query of count.queries.filter(query => /^\s*(SELECT|UPDATE|DELETE)/.test(query.text))) {
      const plan = sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${query.text}`, ...query.values).toArray().map(step => step.detail)
      expect(plan.filter(step => /^SCAN (x|a|s|e|t|u|f|bimbel_s|bimbel_e)/.test(step)), query.text).toEqual([])
    }
  })
}, 60_000)

it('TC-40, TC-43: 1,000 students with a year of attendance: the run that bills the visits, and the report of sessions, read what is open', async () => {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const visits = await newProgram(a, 'Harian', [{ name: 'Kunjungan', planType: 'usage', params: { dueAfterDays: 7 }, amount: 45_000 }])
  const packs = await newProgram(a, 'Privat', [{ name: 'Paket', planType: 'credit', params: { sessions: 8, expiresDays: 60 }, amount: 400_000 }])
  const { today } = await currentMonth(a)
  const ym = today.slice(0, 7), last = addMonths(ym, -1), [year, month] = [Number(ym.slice(0, 4)), Number(ym.slice(5))]
  await withSql((sql) => {
    const admin = sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").one().id
    const upTo = (n: number) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n})`
    sql.exec(`${upTo(1000)} INSERT INTO bimbel_students (id, branch_id, name, birth_date, parent_name, parent_phone, grade, registered_on) SELECT i, ?, 'Siswa ' || i, '2015-01-01', 'Ibu', '6281234567890', 3, '2020-01-01' FROM n`, branch)
    // Every student has both: enrollment i pays per visit, 1000 + i by package.
    for (const [from, program, item, plan, params] of [[0, visits.id, visits.items.Kunjungan!, 'usage', '{"absentCounts":false,"dueAfterDays":7}'], [1000, packs.id, packs.items.Paket!, 'credit', '{"sessions":8,"expiresDays":60,"absentUses":false}']] as const) {
      sql.exec("INSERT INTO bimbel_enrollments (id, student_id, program_id, branch_id, start_on) SELECT ? + id, id, ?, ?, '2020-01-01' FROM bimbel_students", from, program, branch)
      sql.exec('INSERT INTO bimbel_enrollment_fees (id, enrollment_id, fee_item_id, plan_type, params, amount) SELECT ? + id, ? + id, ?, ?, ?, 45000 FROM bimbel_students', from, from, item, plan, params)
    }
    // A lesson a week in each for the year before this month: 52, four or five of them in the last one.
    sql.exec(`${upTo(52)} INSERT INTO bimbel_student_attendance (branch_id, enrollment_id, date, start_min, status) SELECT ?, e.id, date(?, (1 - 7 * i) || ' days'), iif(e.id > 1000, 900, 600), 'hadir' FROM n, bimbel_enrollments e`, branch, `${ym}-01`)
    // Twelve paid invoices each: the packages, the last of which still has sessions, and the visits of all months but the last.
    for (let n = 1; n <= 12; n++) for (const from of [0, 1000]) {
      const id = 10_000 * n + from, key = from ? `topup-${n}` : addMonths(ym, -n - 1)
      sql.exec("INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, paid, owed) SELECT ? + id, 'P' || (? + id), ?, id, '2025-06-01', '2025-06-30', 45000, 45000, 0 FROM bimbel_students", id, id, branch)
      sql.exec("INSERT INTO bimbel_invoice_lines (id, invoice_id, enrollment_fee_id, period_key, category, description, unit_price, amount, sessions) SELECT ? + id, ? + id, ? + id, ?, 'x', 'x', 45000, 45000, ? FROM bimbel_students", id, id, from, key, from ? 8 : null)
      if (from) sql.exec('INSERT INTO bimbel_session_lots (line_id, enrollment_id, granted_on, expires_on, free) SELECT ? + id, 1000 + id, ?, ?, ? FROM bimbel_students', id, today, addDays(today, 60), n === 12 ? 6 : 0)
    }
    sql.exec('UPDATE bimbel_student_attendance SET billed_line_id = 10000 + enrollment_id WHERE enrollment_id <= 1000 AND date < ?', `${last}-01`)
    sql.exec('UPDATE bimbel_student_attendance SET lot_id = (SELECT t.id FROM bimbel_session_lots t WHERE t.enrollment_id = bimbel_student_attendance.enrollment_id LIMIT 1) WHERE enrollment_id > 1000')
    // 100 of them owe two lessons.
    sql.exec('UPDATE bimbel_student_attendance SET owed = 1, lot_id = NULL WHERE enrollment_id > 1900 AND date >= ?', addDays(`${ym}-01`, -13))
    sql.exec('ANALYZE').toArray()

    const report = counted(sql, s => sessionReport(s, admin, null)), card = counted(sql, s => studentCard(s, admin, 950))
    const first = counted(sql, s => generateFor(s, null, year, month)), again = counted(sql, s => generateFor(s, null, year, month))
    expect([first.result, again.result]).toEqual([{ created: 1000, existing: 0, noPrice: [] }, { created: 0, existing: 0, noPrice: [] }])
    expect(report.result).toMatchObject({ items: { length: 1000, 0: { pack: { debt: 2, left: 6 } } } })
    expect(card.result).toMatchObject({ lessons: { length: 104 }, invoices: { length: 24 } })
    expect(sql.exec("SELECT count(*) AS n FROM bimbel_student_attendance a JOIN bimbel_enrollment_fees f ON f.enrollment_id = a.enrollment_id WHERE f.plan_type = 'usage' AND a.billed_line_id IS NULL").one().n).toBe(0)
    within('the report of 1,000 enrollments with a package', report, 40_300, 0)
    within('the card of a student with 104 lessons and 24 invoices', card, 980, 0)
    within('a run that bills 1,000 students for their visits', first, 63_000, 19_000)
    within('the same run again', again, 9_000, 0)
    for (const count of [report, card, first, again]) for (const query of count.queries.filter((query, i, all) => /^\s*(SELECT|UPDATE|DELETE)/.test(query.text) && all.findIndex(other => other.text === query.text) === i)) {
      const plan = sql.exec<{ detail: string }>(`EXPLAIN QUERY PLAN ${query.text}`, ...query.values).toArray().map(step => step.detail)
expect(plan.filter(step => /^SCAN (x|l|a|t|bimbel_(student_a|invoice|session))/.test(step)), query.text).toEqual([])
    }
  })
}, 60_000)
