import { expect, it } from 'vitest'
import { listBalances } from './balance'
import { generateFor, overdue } from './invoices'
import { issueLateFees } from './latefees'
import { pay } from './payments'
import { addMonths } from './periods'
import { findRequest, sendBill } from './requests'
import { addDays } from './time'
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
