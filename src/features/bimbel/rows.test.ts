import { expect, it } from 'vitest'
import { generateFor, overdue } from './invoices'
import { pay } from './payments'
import { addMonths } from './periods'
import { api, currentMonth, newBranch, newProgram, withSql } from './test-support'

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
    const within = (name: string, count: Counted<unknown>, read: number, written: number) => {
      expect(count.read, `${name}: rows read`).toBeLessThanOrEqual(2 * read)
      expect(count.written, `${name}: rows written`).toBeLessThanOrEqual(2 * written)
    }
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
