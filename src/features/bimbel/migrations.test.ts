import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { billedBefore } from './enrollments'
import { generateFor } from './invoices'
import { getReceipt, pay, publicReceipt, voidReceipt } from './payments'
import { localDate, monthOf, yearOf } from './time'
import { moneyProblemsIn } from './test-support'

// bimbel_0004_programs moves the data of v0.2.1 (SPEC 6.18, TC-17 and TC-18), bimbel_0005_balance drops what it was copied
// from and adds phase B, bimbel_0006_student_attendance adds phase C, and the code of this build goes on with the result.

const before = (name: string) => migrations.slice(0, migrations.findIndex(m => m.name === name))
/** Every migration a database of that release has applied. */
const V021 = before('bimbel_0004_programs')
const V030 = before('bimbel_0005_balance')
const V040 = before('bimbel_0006_student_attendance')

type Rows = Record<string, SqlStorageValue>[]
const all = (sql: SqlStorage, query: string): Rows => sql.exec(query).toArray()

/** Runs `check` on a database rewound to v0.2.1; `migrate` then applies the rest of this build, or stops at v0.3.0. */
const onOldDatabase = (check: (sql: SqlStorage, migrate: (until?: typeof V030) => void) => void) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_, { storage }) => {
    await storage.deleteAll()
    applyMigrations(storage, V021)
    storage.sql.exec("INSERT INTO users (username, password_hash, role, must_change_password, active, created_at) VALUES ('admin', 'x', 'admin', 0, 1, '2026-01-01T00:00:00.000Z')")
    storage.sql.exec("INSERT INTO bimbel_branches (id, code, name, qr_secret) VALUES (1, 'SBY', 'Surabaya', ?), (2, 'MLG', 'Malang', ?)", 'a'.repeat(64), 'b'.repeat(64))
    check(storage.sql, until => applyMigrations(storage, until))
  })

const setting = (sql: SqlStorage, key: string, value: unknown) =>
  sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, '2026-01-01T00:00:00.000Z')", key, JSON.stringify(value))

function student(sql: SqlStorage, id: number, over: { branch?: number; grade?: number; status?: string; archived?: boolean } = {}) {
  sql.exec(`INSERT INTO bimbel_students (id, branch_id, name, birth_date, parent_name, parent_phone, grade, status, archived_at, registered_on)
    VALUES (?, ?, ?, '2015-01-01', 'Ibu', '6281234567890', ?, ?, ?, '2025-01-15')`, id, over.branch ?? 1, `Siswa ${id}`, over.grade ?? 3, over.status ?? 'aktif', over.archived ? '2026-01-01T00:00:00.000Z' : null)
}

const today = localDate('Asia/Jakarta')
/** The month `offset` months from now. */
function month(offset: number) {
  const index = yearOf(today) * 12 + monthOf(today) - 1 + offset
  return { year: Math.floor(index / 12), month: index % 12 + 1, first: `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}-01` }
}

/** A bill, and one receipt with its cash entry per payment; a voided payment does not count as paid. */
function bill(sql: SqlStorage, id: number, studentId: number, offset: number, amount: number, payments: { amount: number; voided?: boolean }[] = [], cancelled = false) {
  const { year, month: m } = month(offset)
  const paid = payments.filter(p => !p.voided).reduce((sum, p) => sum + p.amount, 0)
  const status = cancelled ? 'batal' : paid === 0 ? 'belum_bayar' : paid === amount ? 'lunas' : 'sebagian'
  sql.exec(`INSERT INTO bimbel_bills (id, branch_id, student_id, year, month, amount, paid, tariff_id, status, cancel_reason)
    SELECT ?, branch_id, id, ?, ?, ?, ?, 1, ?, ? FROM bimbel_students WHERE id = ?`, id, year, m, amount, paid, status, cancelled ? 'Cuti' : null, studentId)
  payments.forEach((payment, index) => {
    const receipt = id * 10 + index
    const voidedAt = payment.voided ? '2026-06-06T00:00:00.000Z' : null
    sql.exec(`INSERT INTO bimbel_receipts (id, bill_id, branch_id, number, token, payer_name, paid_on, method, amount, recorded_by, sent_at, voided_at, void_reason)
      SELECT ?, ?, branch_id, ?, ?, 'Ayah', '2026-06-05', 'transfer', ?, 1, '2026-06-05T01:00:00.000Z', ?, ? FROM bimbel_students WHERE id = ?`,
    receipt, id, `KW/SBY/2026/06/${receipt}`, String(receipt).padStart(22, 'x'), payment.amount, voidedAt, voidedAt && 'Salah catat', studentId)
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, voided_at, recorded_by)
      SELECT branch_id, '2026-06-05', 'masuk', 'SPP', ?, 'SPP lama', 'spp', ?, ?, 1 FROM bimbel_students WHERE id = ?`, payment.amount, receipt, voidedAt, studentId)
  })
}

/** What each student was invoiced, paid and owes; a cancelled bill counts for nothing. */
const OLD_TOTALS = "SELECT student_id, sum(iif(status = 'batal', 0, amount)) AS total, sum(iif(status = 'batal', 0, paid)) AS paid, sum(iif(status = 'batal', 0, amount - paid)) AS owed FROM bimbel_bills GROUP BY 1 ORDER BY 1"
/** Lines, invoices, balances and requests that do not add up. The cash of the made-up old rows is compared by itself. */
const moneyOf = (sql: SqlStorage) => moneyProblemsIn(sql).filter(problem => !problem.startsWith('cash '))
const TOTALS = 'SELECT student_id, sum(iif(voided_at IS NULL, total, 0)) AS total, sum(iif(voided_at IS NULL, paid, 0)) AS paid, sum(owed) AS owed FROM bimbel_invoices GROUP BY 1 ORDER BY 1'
const CASH_REPORT = "SELECT branch_id, substr(date, 1, 7) AS month, type, category, count(*) AS n, sum(amount) AS total FROM bimbel_cash WHERE voided_at IS NULL GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4"

describe('bimbel_0004_programs (upgrade from v0.2.1)', () => {
  it('TC-17, TC-18: keeps every amount, state, receipt and cash entry, and copies the price v0.2.1 would bill next', () => onOldDatabase((sql, migrate) => {
    setting(sql, 'bimbel.registrationFee', 150000)
    sql.exec(`INSERT INTO bimbel_tariffs (id, level, grade_min, grade_max, amount, valid_from) VALUES
      (1, 'SD', 1, 6, 250000, '2025-01-01'), (2, 'SMP', 7, 9, 300000, '2025-01-01'), (3, 'SD', 1, 6, 275000, '${month(1).first}')`)
    student(sql, 1)
    student(sql, 2, { branch: 2 })
    student(sql, 3, { grade: 8, status: 'cuti' })
    student(sql, 4, { grade: 5, status: 'keluar' })
    student(sql, 5, { archived: true })
    student(sql, 6, { grade: 11 })
    bill(sql, 1, 1, -2, 250000, [{ amount: 100000 }, { amount: 150000 }])
    bill(sql, 2, 1, -1, 250000, [{ amount: 100000 }])
    bill(sql, 3, 1, 0, 250000)
    bill(sql, 4, 2, -3, 250000, [{ amount: 250000, voided: true }])
    bill(sql, 5, 2, -2, 250000, [], true)
    bill(sql, 6, 3, -1, 300000, [{ amount: 300000 }])
    bill(sql, 7, 4, -4, 250000)
    bill(sql, 8, 5, -4, 250000)
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, voided_at) VALUES
      (1, '2026-05-02', 'keluar', 'Listrik', 90000, 'Token', 'manual', NULL, NULL), (2, '2026-05-02', 'masuk', 'Pendaftaran', 100000, '', 'pendaftaran', 2, NULL), (1, '2026-05-02', 'masuk', 'Pendaftaran', 100000, '', 'pendaftaran', 4, NULL), (1, '2026-05-03', 'keluar', 'ATK', 5000, '', 'manual', NULL, '2026-05-04T00:00:00.000Z')`)
    sql.exec("INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (1, 2026, 6, 5)")
    sql.exec("INSERT INTO bimbel_billing_runs (year, month, source, created) VALUES (2026, 6, 'auto', 4)")

    const before = {
      totals: all(sql, OLD_TOTALS),
      tariffs: all(sql, 'SELECT grade_min, grade_max, amount, valid_from FROM bimbel_tariffs ORDER BY id'),
      bills: all(sql, "SELECT id, branch_id, student_id, printf('%04d-%02d', year, month) AS key, amount AS total, paid, iif(status = 'batal', 0, amount - paid) AS owed, status = 'batal' AS voided, cancel_reason AS reason FROM bimbel_bills ORDER BY id"),
      overdue: all(sql, `SELECT student_id, count(*) AS n, sum(amount - paid) AS owed FROM bimbel_bills WHERE status IN ('belum_bayar', 'sebagian') AND year * 12 + month - 1 < ${yearOf(today) * 12 + monthOf(today) - 1} GROUP BY 1 ORDER BY 1`),
      receipts: all(sql, 'SELECT r.id, r.bill_id, r.branch_id, b.student_id, number, token, payer_name, paid_on, method, r.amount, recorded_by, sent_at, voided_at, void_reason, r.created_at FROM bimbel_receipts r JOIN bimbel_bills b ON b.id = r.bill_id ORDER BY r.id'),
      cash: all(sql, "SELECT id, branch_id, date, type, category, amount, note, iif(source = 'spp', 'pembayaran', source) AS source, source_id, voided_at, recorded_by, created_at FROM bimbel_cash ORDER BY id"),
      report: all(sql, CASH_REPORT),
      kept: [all(sql, 'SELECT * FROM bimbel_receipt_counters'), all(sql, 'SELECT * FROM bimbel_billing_runs')],
    }
    expect(before.overdue).toHaveLength(4) // students 1, 2, 4 and 5
    migrate()

    expect(all(sql, 'PRAGMA foreign_key_check')).toEqual([])
    expect(all(sql, TOTALS)).toEqual(before.totals)
    expect(all(sql, `SELECT i.id, i.branch_id, i.student_id, l.period_key AS key, i.total, i.paid, i.owed, i.voided_at IS NOT NULL AS voided, i.void_reason AS reason
      FROM bimbel_invoices i JOIN bimbel_invoice_lines l ON l.invoice_id = i.id ORDER BY i.id`)).toEqual(before.bills)
    expect(all(sql, `SELECT student_id, count(*) AS n, sum(owed) AS owed FROM bimbel_invoices WHERE owed > 0 AND due_on < '${today}' GROUP BY 1 ORDER BY 1`)).toEqual(before.overdue)
    expect(all(sql, `SELECT p.id, l.invoice_id AS bill_id, p.branch_id, p.student_id, number, token, payer_name, paid_on, method, a.amount, recorded_by, sent_at, a.voided_at, void_reason, p.created_at
      FROM bimbel_payments p JOIN bimbel_allocations a ON a.payment_id = p.id AND a.amount = p.amount AND a.voided_at IS p.voided_at JOIN bimbel_invoice_lines l ON l.id = a.line_id
      WHERE p.status = 'diterima' ORDER BY p.id`)).toEqual(before.receipts)
    // The kept totals agree with the allocations they stand for.
    expect(all(sql, `SELECT i.id FROM bimbel_invoices i WHERE i.paid <> (SELECT coalesce(sum(a.amount), 0) FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id
      WHERE l.invoice_id = i.id AND a.voided_at IS NULL)`)).toEqual([])
    expect(all(sql, 'SELECT id, branch_id, date, type, category, amount, note, source, source_id, voided_at, recorded_by, created_at FROM bimbel_cash ORDER BY id')).toEqual(before.cash)
    expect(all(sql, CASH_REPORT)).toEqual(before.report)
    expect([all(sql, 'SELECT * FROM bimbel_receipt_counters'), all(sql, 'SELECT * FROM bimbel_billing_runs')]).toEqual(before.kept)

    // Prices: student 1 is billed up to this month, so next month's tariff; the others this month's; grade 11 has none.
    expect(all(sql, 'SELECT e.student_id, e.branch_id, e.start_on, e.status, f.fee_item_id, f.amount FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id ORDER BY 1')).toEqual([
      { student_id: 1, branch_id: 1, start_on: '2025-01-15', status: 'aktif', fee_item_id: 1, amount: 275000 },
      { student_id: 2, branch_id: 2, start_on: '2025-01-15', status: 'aktif', fee_item_id: 1, amount: 250000 },
      { student_id: 3, branch_id: 1, start_on: '2025-01-15', status: 'aktif', fee_item_id: 1, amount: 300000 },
      { student_id: 4, branch_id: 1, start_on: '2025-01-15', status: 'berhenti', fee_item_id: 1, amount: 250000 },
      { student_id: 5, branch_id: 1, start_on: '2025-01-15', status: 'aktif', fee_item_id: 1, amount: 250000 },
      { student_id: 6, branch_id: 1, start_on: '2025-01-15', status: 'aktif', fee_item_id: 1, amount: null },
    ])
    expect(all(sql, 'SELECT grade_min, grade_max, amount, valid_from FROM bimbel_fee_prices WHERE fee_item_id = 1 ORDER BY id')).toEqual(before.tariffs)
    expect(all(sql, 'SELECT grade_min, grade_max, amount FROM bimbel_fee_prices WHERE fee_item_id = 2')).toEqual([{ grade_min: 0, grade_max: 12, amount: 150000 }])

    // TC-42: a student who had left is known to have paid the registration, which was only a cash entry, and the old bill.
    expect(billedBefore(sql, 4)).toEqual([
      { feeItemId: 2, description: 'Pendaftaran', through: null, number: null }, { feeItemId: 1, description: expect.stringMatching(/^SPP /), through: month(-4).first.slice(0, 7), number: expect.stringMatching(/^INV\/SBY\//) },
    ])

    // A billed month stays taken, a cancelled one included; new rows do not reuse an old id.
    for (const key of ['bill 1', 'bill 5']) {
      const line = sql.exec<{ fee: number; period: string }>('SELECT enrollment_fee_id AS fee, period_key AS period FROM bimbel_invoice_lines WHERE id = ?', Number(key.slice(5))).one()
      expect(() => sql.exec("INSERT INTO bimbel_invoice_lines (invoice_id, enrollment_fee_id, period_key, category, description, unit_price, amount) VALUES (1, ?, ?, 'SPP', 'SPP', 1, 1)", line.fee, line.period), key).toThrow(/UNIQUE/)
    }
    expect(sql.exec("INSERT INTO bimbel_cash (branch_id, date, type, category, amount) VALUES (1, '2026-07-01', 'masuk', 'Lain', 1) RETURNING id").one().id).toBe(before.cash.length + 1)
    expect(sql.exec("INSERT INTO bimbel_payments (branch_id, student_id, paid_on, method, amount, status) VALUES (1, 1, '2026-07-01', 'tunai', 1, 'menunggu') RETURNING id").one().id).toBe(61)
    expect(all(sql, "SELECT name FROM sqlite_master WHERE name LIKE '%_new'")).toEqual([])
  }))

  it('TC-17, TC-18: goes on where v0.2.1 stopped: billed months, the next month’s price, old links, the counter, voiding', () => onOldDatabase((sql, migrate) => {
    sql.exec(`INSERT INTO bimbel_tariffs (id, level, grade_min, grade_max, amount, valid_from) VALUES (1, 'SD', 1, 6, 250000, '2025-01-01'), (2, 'SD', 1, 6, 275000, '${month(1).first}')`)
    student(sql, 1)
    student(sql, 2)
    bill(sql, 1, 1, -2, 250000, [{ amount: 100000 }, { amount: 150000 }])
    bill(sql, 2, 1, -1, 250000, [], true)
    bill(sql, 3, 1, 0, 250000)
    bill(sql, 4, 2, 0, 250000, [{ amount: 250000, voided: true }, { amount: 50000 }])
    sql.exec('INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (1, 2026, 6, 5)')
    migrate()
    const lines = () => all(sql, 'SELECT x.student_id, l.period_key, l.amount, x.voided_at IS NOT NULL AS voided FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id WHERE x.student_id = 1 ORDER BY l.period_key')
    const old = lines()
    for (const offset of [-2, -1, 0]) generateFor(sql, null, month(offset).year, month(offset).month)
    expect(lines()).toEqual(old) // the cancelled month included
    expect(generateFor(sql, null, month(1).year, month(1).month)).toEqual({ created: 2, existing: 0, noPrice: [] })
    expect(lines().at(-1)).toEqual({ student_id: 1, period_key: month(1).first.slice(0, 7), amount: 275000, voided: 0 })

    // Receipts 10 and 11 were two parts of bill 1; 40 was voided.
    expect(publicReceipt(sql, 'x'.repeat(20) + '11')).toMatchObject({ number: 'KW/SBY/2026/06/11', studentName: 'Siswa 1', payerName: 'Ayah', amount: 150000, method: 'transfer', voided: false, leftAfter: 0, lines: [{ amount: 150000, leftAfter: 0, installment: 2 }] })
    expect(publicReceipt(sql, 'x'.repeat(20) + '10')).toMatchObject({ leftAfter: 150000, lines: [{ installment: 1 }] })
    expect(publicReceipt(sql, 'x'.repeat(20) + '40')).toMatchObject({ number: 'KW/SBY/2026/06/40', amount: 250000, voided: true, voidReason: 'Salah catat' })
    expect(getReceipt(sql, 1, 41)).toMatchObject({ number: 'KW/SBY/2026/06/41', leftAfter: 200000, sentAt: '2026-06-05T01:00:00.000Z' })

    expect(pay(sql, 1, 2, { method: 'tunai', paidOn: '2026-06-20', invoices: [{ invoiceId: 4, amount: 200000 }] })).toMatchObject({ number: 'KW/SBY/2026/06/0006' })
    expect(voidReceipt(sql, 1, 10, { reason: 'Salah siswa' })).toEqual({ ok: true })
    expect(all(sql, 'SELECT paid, owed FROM bimbel_invoices WHERE id = 1')).toEqual([{ paid: 150000, owed: 100000 }])
    expect(all(sql, "SELECT source_id, voided_at IS NOT NULL AS voided FROM bimbel_cash WHERE source_id IN (10, 11) ORDER BY source_id")).toEqual([{ source_id: 10, voided: 1 }, { source_id: 11, voided: 0 }])
  }))

  it('numbers old bills per branch and year, on the day they were made in the business time zone', () => onOldDatabase((sql, migrate) => {
    setting(sql, 'bimbel.timezone', 'Asia/Makassar')
    sql.exec("INSERT INTO bimbel_tariffs (id, level, grade_min, grade_max, amount, valid_from) VALUES (1, 'SD', 1, 6, 250000, '2025-01-01')")
    student(sql, 1)
    student(sql, 2, { branch: 2 })
    // The automatic run is at 00:10 local time: 16:10 UTC on the day before in Makassar.
    const add = (id: number, studentId: number, year: number, m: number, at: string) =>
      sql.exec('INSERT INTO bimbel_bills (id, branch_id, student_id, year, month, amount, created_at) SELECT ?, branch_id, id, ?, ?, 250000, ? FROM bimbel_students WHERE id = ?', id, year, m, at, studentId)
    add(1, 1, 2025, 12, '2025-11-30T16:10:00.000Z')
    add(2, 2, 2025, 12, '2025-11-30T16:10:00.000Z')
    add(3, 1, 2026, 1, '2025-12-31T16:10:00.000Z')
    add(4, 1, 2026, 2, '2026-01-31T16:10:00.000Z')
    migrate()

    expect(all(sql, 'SELECT i.number, i.issued_on, i.due_on, l.description FROM bimbel_invoices i JOIN bimbel_invoice_lines l ON l.invoice_id = i.id ORDER BY i.id')).toEqual([
      { number: 'INV/SBY/2025/000001', issued_on: '2025-12-01', due_on: '2025-12-31', description: 'SPP Desember 2025' },
      { number: 'INV/MLG/2025/000001', issued_on: '2025-12-01', due_on: '2025-12-31', description: 'SPP Desember 2025' },
      { number: 'INV/SBY/2026/000001', issued_on: '2026-01-01', due_on: '2026-01-31', description: 'SPP Januari 2026' },
      { number: 'INV/SBY/2026/000002', issued_on: '2026-02-01', due_on: '2026-02-28', description: 'SPP Februari 2026' },
    ])
    expect(all(sql, 'SELECT * FROM bimbel_invoice_counters ORDER BY branch_id, year')).toEqual([
      { branch_id: 1, year: 2025, last: 1 }, { branch_id: 1, year: 2026, last: 2 }, { branch_id: 2, year: 2025, last: 1 },
    ])
    // No fee was ever saved: v0.2.1's default.
    expect(all(sql, 'SELECT amount FROM bimbel_fee_prices WHERE fee_item_id = 2')).toEqual([{ amount: 100000 }])
  }))

  it('gives an empty database the program Reguler, without a monthly price', () => onOldDatabase((sql, migrate) => {
    migrate()
    expect(all(sql, 'SELECT p.name AS program, p.branch_id, i.name, i.plan_type, i.required, i.params, (SELECT amount FROM bimbel_fee_prices f WHERE f.fee_item_id = i.id) AS price FROM bimbel_programs p JOIN bimbel_fee_items i ON i.program_id = p.id ORDER BY i.sort')).toEqual([
      { program: 'Reguler', branch_id: null, name: 'Pendaftaran', plan_type: 'one_time', required: 1, params: '{}', price: 100000 },
      { program: 'Reguler', branch_id: null, name: 'SPP', plan_type: 'recurring', required: 1, params: '{"interval":1,"periods":null,"dueDay":31,"prorate":false}', price: null },
    ])
    expect(all(sql, 'SELECT count(*) AS n FROM bimbel_invoices')).toEqual([{ n: 0 }])
  }))
})

/** v0.2.1 data taken to v0.3.0, then what only v0.3.0 could write: several lines, a discount, one receipt for two invoices. */
function phaseA(sql: SqlStorage, migrate: (until?: typeof V030) => void) {
  sql.exec("INSERT INTO bimbel_tariffs (id, level, grade_min, grade_max, amount, valid_from) VALUES (1, 'SD', 1, 6, 250000, '2025-01-01')")
  for (const id of [1, 2]) student(sql, id)
  student(sql, 3, { status: 'cuti' })
  student(sql, 4, { status: 'cuti', branch: 2 })
  student(sql, 5, { status: 'cuti', archived: true })
  student(sql, 6, { status: 'keluar' })
  student(sql, 7, { status: 'cuti', grade: 11 }) // no price, so never billed
  bill(sql, 1, 1, -1, 250000, [{ amount: 100000 }, { amount: 50000, voided: true }])
  bill(sql, 2, 2, 0, 250000)
  bill(sql, 3, 3, -4, 250000, [{ amount: 250000 }]) // on leave since: nothing after that month
  bill(sql, 4, 4, 0, 250000)
  bill(sql, 5, 5, -1, 250000)
  bill(sql, 6, 6, -5, 250000, [], true)
  migrate(V030)
  const start = `${month(-1).first.slice(0, 7)}-10`
  sql.exec(`INSERT INTO bimbel_programs (id, name) VALUES (2, 'Intensif');
    INSERT INTO bimbel_fee_items (id, program_id, name, category, plan_type, params) VALUES (3, 2, 'Daftar', 'Pendaftaran', 'one_time', '{}'),
      (4, 2, 'Paket', 'Paket', 'installment', '{"dp":300000,"count":2,"interval":1,"dueDay":10}'), (5, 2, 'Modul', 'Modul', 'recurring', '{"interval":6,"periods":null,"dueDay":5,"prorate":false}');
    INSERT INTO bimbel_enrollments (id, student_id, program_id, branch_id, start_on, status) VALUES (101, 2, 2, 1, '${start}', 'aktif'), (102, 3, 2, 1, '${start}', 'aktif'), (103, 3, 2, 1, '${start}', 'berhenti');
    INSERT INTO bimbel_enrollment_fees (id, enrollment_id, fee_item_id, amount, plan_type, params) VALUES (201, 101, 3, 100000, 'one_time', '{}'),
      (202, 101, 4, 900000, 'installment', '{"dp":300000,"count":2,"interval":1,"dueDay":10}'), (203, 102, 5, 60000, 'recurring', '{"interval":6,"periods":null,"dueDay":5,"prorate":false}');
    INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, paid, owed, voided_at, void_reason) VALUES
      (11, 'INV/SBY/2026/000091', 1, 2, '${start}', '${start}', 380000, 330000, 50000, NULL, NULL), (12, 'INV/SBY/2026/000092', 1, 2, '${start}', '${month(0).first}', 300000, 300000, 0, NULL, NULL),
      (13, 'INV/SBY/2026/000093', 1, 3, '${start}', '${start}', 60000, 0, 60000, NULL, NULL), (14, 'INV/SBY/2026/000094', 1, 2, '${start}', '${start}', 5000, 0, 0, '2026-06-06T00:00:00.000Z', 'Salah');
    INSERT INTO bimbel_invoice_lines (id, invoice_id, enrollment_fee_id, period_key, category, description, unit_price, discount, amount, holds_period) VALUES
      (21, 11, 201, 'once', 'Pendaftaran', 'Daftar', 100000, 20000, 80000, 1), (22, 11, 202, 'dp', 'Paket', 'Paket, DP', 300000, 0, 300000, 1), (23, 12, 202, 'cicil-1', 'Paket', 'Paket, cicilan 1 dari 2', 300000, 0, 300000, 1),
      (24, 13, 203, '${start.slice(0, 7)}', 'Modul', 'Modul', 60000, 0, 60000, 1), (25, 14, 202, 'cicil-2', 'Paket', 'Paket', 5000, 0, 5000, 0);
    INSERT INTO bimbel_payments (id, branch_id, student_id, number, token, payer_name, paid_on, method, amount, recorded_by) VALUES (91, 1, 2, 'KW/SBY/2026/06/0091', 'yyyyyyyyyyyyyyyyyyyy91', 'Ibu', '2026-06-20', 'tunai', 630000, 1);
    INSERT INTO bimbel_allocations (line_id, amount, payment_id) VALUES (21, 80000, 91), (22, 250000, 91), (23, 300000, 91);
    INSERT INTO bimbel_cash (branch_id, date, type, category, amount, source, source_id) VALUES (1, '2026-06-20', 'masuk', 'Pendaftaran', 80000, 'pembayaran', 91), (1, '2026-06-20', 'masuk', 'Paket', 550000, 'pembayaran', 91)`)
}

describe('bimbel_0005_balance', () => {
  const KEPT = ['students', 'programs', 'fee_items', 'fee_prices', 'enrollments', 'enrollment_fees', 'invoices', 'invoice_lines', 'invoice_counters', 'payments', 'allocations', 'receipt_counters', 'cash', 'billing_runs', 'audit']

  it('keeps every row of v0.3.0 and each student’s invoiced, paid and owed amounts, and drops the tables of v0.2.1', () => onOldDatabase((sql, migrate) => {
    phaseA(sql, migrate)
    // What 0004 copied is still there, amount for amount, just before its source goes.
    expect(all(sql, `SELECT b.id FROM bimbel_bills b LEFT JOIN bimbel_invoices x ON x.id = b.id AND x.student_id = b.student_id AND x.total = b.amount AND x.paid = b.paid WHERE x.id IS NULL`)).toEqual([])
    expect(all(sql, `SELECT r.id FROM bimbel_receipts r LEFT JOIN bimbel_payments p ON p.id = r.id AND p.number = r.number AND p.token = r.token AND p.amount = r.amount AND p.voided_at IS r.voided_at WHERE p.id IS NULL`)).toEqual([])
    expect(all(sql, `SELECT t.id FROM bimbel_tariffs t LEFT JOIN bimbel_fee_prices p ON p.id = t.id AND p.amount = t.amount AND p.valid_from = t.valid_from WHERE p.id IS NULL`)).toEqual([])
    const columns = Object.fromEntries(KEPT.map(name => [name, sql.exec<{ name: string }>(`PRAGMA table_info("bimbel_${name}")`).toArray().map(row => row.name).join(', ')]))
    const rows = () => KEPT.map(name => all(sql, `SELECT ${columns[name]} FROM bimbel_${name} ORDER BY 1, 2`))
    const overdue = () => all(sql, `SELECT student_id, count(*) AS n, sum(owed) AS owed FROM bimbel_invoices WHERE owed > 0 AND due_on < '${today}' GROUP BY 1 ORDER BY 1`)
    const old = { rows: rows(), totals: all(sql, TOTALS), overdue: overdue(), cash: all(sql, CASH_REPORT) }
    expect(old.totals).toContainEqual({ student_id: 2, total: 930000, paid: 630000, owed: 300000 })
    migrate()

    expect(rows()).toEqual(old.rows)
    expect({ rows: rows(), totals: all(sql, TOTALS), overdue: overdue(), cash: all(sql, CASH_REPORT) }).toEqual(old)
    expect(all(sql, 'PRAGMA foreign_key_check')).toEqual([])
    expect(all(sql, "SELECT name FROM sqlite_master WHERE name LIKE 'bimbel_bill%' OR name LIKE 'bimbel_tariff%' OR name = 'bimbel_receipts' ORDER BY name").map(row => row.name)).toEqual(['bimbel_billing_runs', 'bimbel_billing_runs_month'])
    expect(all(sql, "SELECT count(*) AS n FROM bimbel_payments WHERE plan IS NOT NULL OR request_id IS NOT NULL OR verified_by IS NOT NULL OR reject_reason IS NOT NULL")).toEqual([{ n: 0 }])
    // Old receipts still open by their links, and money can still be taken and given back.
    expect(publicReceipt(sql, 'x'.repeat(20) + '10')).toMatchObject({ number: 'KW/SBY/2026/06/10', amount: 100000 })
    expect(publicReceipt(sql, 'y'.repeat(20) + '91')).toMatchObject({ amount: 630000, lines: [{ amount: 80000 }, { amount: 250000, leftAfter: 50000 }, { amount: 300000 }] })
    expect(voidReceipt(sql, 1, 91, { reason: 'Salah' })).toEqual({ ok: true })
    expect(all(sql, 'SELECT paid, owed FROM bimbel_invoices WHERE id IN (11, 12) ORDER BY id')).toEqual([{ paid: 0, owed: 380000 }, { paid: 0, owed: 300000 }])
  }))

  it('TC-30: opens a leave for each active enrollment of a student on leave, and no month from then on bills them', () => onOldDatabase((sql, migrate) => {
    phaseA(sql, migrate)
    migrate()
    expect(all(sql, 'SELECT e.student_id, p.enrollment_id, p.from_on, p.to_on FROM bimbel_enrollment_pauses p JOIN bimbel_enrollments e ON e.id = p.enrollment_id ORDER BY p.enrollment_id')).toEqual([
      { student_id: 3, enrollment_id: 3, from_on: month(-3).first, to_on: null }, // the month after the last one billed
      { student_id: 4, enrollment_id: 4, from_on: month(0).first, to_on: null }, // this month was billed: from its first day
      { student_id: 5, enrollment_id: 5, from_on: month(0).first, to_on: null },
      { student_id: 7, enrollment_id: 7, from_on: '2025-01-15', to_on: null }, // never billed: from the start
      { student_id: 3, enrollment_id: 102, from_on: month(0).first, to_on: null }, // every six months, billed last month
    ])
    const last = sql.exec<{ id: number }>('SELECT max(id) AS id FROM bimbel_invoices').one().id
    for (const offset of [-4, -3, -2, -1, 0, 1]) generateFor(sql, null, month(offset).year, month(offset).month)
    // Student 4 was billed this month and never before. Those earlier months precede the leave, so they are asked for
    // when somebody generates them, as from any student.
    expect(all(sql, `SELECT x.student_id, l.period_key FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id WHERE x.id > ${last} AND x.student_id IN (3, 4, 5, 7) ORDER BY x.id`)).toEqual(
      [-4, -3, -2, -1].map(offset => ({ student_id: 4, period_key: month(offset).first.slice(0, 7) })))
  }))

  it('the database itself refuses a second late fee, a source-less allocation, a shared open amount and a changed ledger', () => onOldDatabase((sql, migrate) => {
    phaseA(sql, migrate)
    migrate()
    const late = (id: number) => sql.exec("INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, owed, late_of) VALUES (?, ?, 1, 1, '2026-07-01', '2026-07-01', 5000, 5000, 1)", id, `INV/X/${id}`)
    late(501)
    expect(() => late(502)).toThrow(/UNIQUE/)
    sql.exec("INSERT INTO bimbel_balance (id, student_id, branch_id, delta, kind, payment_id) VALUES (1, 1, 1, 5000, 'lebih', 10)")
    expect(() => sql.exec('INSERT INTO bimbel_allocations (line_id, amount) VALUES (1, 1)')).toThrow(/CHECK/)
    expect(() => sql.exec('INSERT INTO bimbel_allocations (line_id, amount, payment_id, balance_id) VALUES (1, 1, 10, 1)')).toThrow(/CHECK/)
    expect(() => sql.exec('UPDATE bimbel_balance SET delta = 1')).toThrow(/append-only/)
    expect(() => sql.exec('DELETE FROM bimbel_balance')).toThrow(/append-only/)
    expect(() => sql.exec("INSERT INTO bimbel_balance (student_id, branch_id, delta, kind) VALUES (1, 1, 5000, 'pakai')")).toThrow(/CHECK/)
    const request = (code: number | null, status = 'terbuka') => sql.exec("INSERT INTO bimbel_transfer_requests (branch_id, student_id, amount, code, payable, status, sent_on, expires_on) VALUES (1, 1, 1000, ?, ?, ?, '2026-07-01', '2026-07-31')", code, 1000 + (code ?? 0), status)
    request(5); request(null); request(null); request(5, 'terpakai')
    expect(() => request(5)).toThrow(/UNIQUE/)
  }))
})

describe('bimbel_0006_student_attendance (upgrade from v0.4.0)', () => {
  /** What only v0.4.0 could write: a discount, a closed leave, an overpayment used and undone, credit notes, a request, a waiting transfer, a late fee. */
  function phaseB(sql: SqlStorage, migrate: (until?: typeof V030) => void) {
    phaseA(sql, migrate)
    migrate(V040)
    sql.exec(`INSERT INTO bimbel_discounts (id, name, kind, value) VALUES (1, 'Kakak-adik', 'percent', 10);
      INSERT INTO bimbel_enrollment_fee_discounts (enrollment_fee_id, discount_id, name, kind, value, valid_from) VALUES (203, 1, 'Kakak-adik', 'percent', 10, '${month(0).first.slice(0, 7)}');
      INSERT INTO bimbel_enrollment_pauses (enrollment_id, from_on, to_on) VALUES (101, '2026-01-01', '2026-01-31');
      INSERT INTO bimbel_payments (id, branch_id, student_id, number, token, payer_name, paid_on, method, amount, recorded_by) VALUES (92, 1, 2, 'KW/SBY/2026/06/0092', 'yyyyyyyyyyyyyyyyyyyy92', 'Ibu', '2026-06-21', 'tunai', 90000, 1);
      INSERT INTO bimbel_payments (id, branch_id, student_id, payer_name, paid_on, method, amount, status, plan) VALUES (93, 1, 1, 'Ibu', '2026-06-22', 'transfer', 150000, 'menunggu', '[{"invoiceId":1,"amount":150000}]');
      INSERT INTO bimbel_cash (branch_id, date, type, category, amount, source, source_id) VALUES (1, '2026-06-21', 'masuk', 'Saldo siswa', 90000, 'pembayaran', 92);
      INSERT INTO bimbel_balance (id, student_id, branch_id, delta, kind, payment_id) VALUES (1, 2, 1, 90000, 'lebih', 92);
      INSERT INTO bimbel_balance (id, student_id, branch_id, delta, kind, note) VALUES (2, 2, 1, -50000, 'pakai', 'INV/SBY/2026/000091'), (3, 2, 1, -20000, 'pakai', 'x');
      INSERT INTO bimbel_balance (id, student_id, branch_id, delta, kind, undoes) VALUES (4, 2, 1, 20000, 'batal', 3);
      INSERT INTO bimbel_allocations (line_id, amount, balance_id) VALUES (22, 50000, 2);
      UPDATE bimbel_invoices SET paid = 380000, owed = 0 WHERE id = 11;
      INSERT INTO bimbel_credit_notes (id, line_id, amount, to_balance, reason) VALUES (1, 23, 100000, 100000, 'Batal ikut'), (2, 24, 10000, 0, 'Harga lama');
      INSERT INTO bimbel_balance (student_id, branch_id, delta, kind, credit_note_id) VALUES (2, 1, 100000, 'nota', 1);
      UPDATE bimbel_invoices SET paid = 200000 WHERE id = 12;
      UPDATE bimbel_invoices SET owed = 50000 WHERE id = 13;
      INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, owed, late_of) VALUES (15, 'INV/SBY/2026/000095', 1, 3, '${today}', '${today}', 5000, 5000, 13);
      INSERT INTO bimbel_invoice_lines (invoice_id, category, description, unit_price, amount) VALUES (15, 'Denda', 'Denda keterlambatan', 5000, 5000);
      INSERT INTO bimbel_transfer_requests (id, branch_id, student_id, amount, code, payable, sent_on, expires_on) VALUES (1, 1, 3, 50000, 7, 50007, '${today}', '2099-12-31');
      INSERT INTO bimbel_transfer_request_invoices (request_id, invoice_id, amount) VALUES (1, 13, 50000)`)
  }

  it('changes no row of v0.4.0 and starts without lessons or packages', () => onOldDatabase((sql, migrate) => {
    phaseB(sql, migrate)
    const names = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'bimbel_%' ORDER BY name").toArray().map(row => row.name)
    expect(names).toContain('bimbel_credit_notes')
    const columns = new Map(names.map(name => [name, sql.exec<{ name: string }>(`PRAGMA table_info("${name}")`).toArray().map(row => row.name).join(', ')]))
    const rows = () => names.map(name => [name, all(sql, `SELECT ${columns.get(name)} FROM ${name} ORDER BY 1, 2`)])
    const old = rows()
    expect(moneyOf(sql)).toEqual([])
    migrate()

    expect(rows()).toEqual(old)
    expect(moneyOf(sql)).toEqual([])
    expect(all(sql, 'PRAGMA foreign_key_check')).toEqual([])
    expect(all(sql, 'SELECT count(*) AS n FROM bimbel_invoice_lines WHERE sessions IS NOT NULL')).toEqual([{ n: 0 }])
    expect(all(sql, 'SELECT count(*) AS n FROM bimbel_credit_notes WHERE sessions <> 0')).toEqual([{ n: 0 }])
    expect(all(sql, 'SELECT (SELECT count(*) FROM bimbel_student_attendance) AS lessons, (SELECT count(*) FROM bimbel_session_lots) AS lots')).toEqual([{ lessons: 0, lots: 0 }])
    // Money goes on: the credit note's balance is still there, so the receipt under it can only be voided after the note.
    expect(voidReceipt(sql, 1, 91, { reason: 'Salah' })).toMatchObject({ status: 409 })
    expect(pay(sql, 1, 3, { method: 'tunai', invoices: [{ invoiceId: 13, amount: 50000 }] })).toMatchObject({ amount: 50000 })
  }))

  it('the database itself refuses the same lesson twice, two lots for a line, and a lesson both covered and owed', () => onOldDatabase((sql, migrate) => {
    phaseB(sql, migrate)
    migrate()
    sql.exec('UPDATE bimbel_invoice_lines SET sessions = 8 WHERE id = 22')
    const lot = (id: number, over = '') => sql.exec(`INSERT INTO bimbel_session_lots (id, line_id, enrollment_id, granted_on, expires_on, free) VALUES (?, 22, 101, '2026-07-01', ${over || 'NULL'}, 8)`, id)
    expect(() => lot(1, "'2026-06-30'")).toThrow(/CHECK/)
    lot(1)
    expect(() => lot(2)).toThrow(/UNIQUE/)
    expect(() => sql.exec('UPDATE bimbel_session_lots SET free = -1')).toThrow(/CHECK/)
    expect(() => sql.exec('UPDATE bimbel_invoice_lines SET sessions = 1 WHERE enrollment_fee_id IS NULL')).toThrow(/CHECK/)
    const lesson = (start: number, status: string, lotId: number | null, owed: number) => sql.exec("INSERT INTO bimbel_student_attendance (branch_id, enrollment_id, date, start_min, status, lot_id, owed) VALUES (1, 101, '2026-07-01', ?, ?, ?, ?)", start, status, lotId, owed)
    lesson(900, 'hadir', 1, 0)
    expect(() => lesson(900, 'izin', null, 0)).toThrow(/UNIQUE/)
    expect(() => lesson(960, 'hadir', 1, 1)).toThrow(/CHECK/)
    expect(() => lesson(960, 'sakit', null, 0)).toThrow(/CHECK/)
    lesson(960, 'alpa', null, 1)
  }))
})
