import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { billedBefore } from './enrollments'
import { generateFor } from './invoices'
import { getReceipt, pay, publicReceipt, voidReceipt } from './payments'
import { localDate, monthOf, yearOf } from './time'

// bimbel_0004_programs moves the data of v0.2.1 (SPEC 6.18, TC-17 and TC-18), and the code of this build goes on with it.

/** Every migration a v0.2.1 database has applied. */
const RELEASED = migrations.slice(0, migrations.findIndex(m => m.name === 'bimbel_0004_programs'))

type Rows = Record<string, SqlStorageValue>[]
const all = (sql: SqlStorage, query: string): Rows => sql.exec(query).toArray()

/** Runs `check` on a database rewound to v0.2.1; `migrate` then applies the rest of this build. */
const onOldDatabase = (check: (sql: SqlStorage, migrate: () => void) => void) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_, { storage }) => {
    await storage.deleteAll()
    applyMigrations(storage, RELEASED)
    storage.sql.exec("INSERT INTO users (username, password_hash, role, must_change_password, active, created_at) VALUES ('admin', 'x', 'admin', 0, 1, '2026-01-01T00:00:00.000Z')")
    storage.sql.exec("INSERT INTO bimbel_branches (id, code, name, qr_secret) VALUES (1, 'SBY', 'Surabaya', ?), (2, 'MLG', 'Malang', ?)", 'a'.repeat(64), 'b'.repeat(64))
    check(storage.sql, () => applyMigrations(storage))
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
    expect(all(sql, 'SELECT grade_min, grade_max, amount, valid_from FROM bimbel_fee_prices WHERE fee_item_id = 1 ORDER BY id')).toEqual(
      all(sql, 'SELECT grade_min, grade_max, amount, valid_from FROM bimbel_tariffs ORDER BY id'))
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
