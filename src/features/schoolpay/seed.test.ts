import { describe, expect, it } from 'vitest'
import { PASSWORD, call } from '../../../tests/helpers'
import { SeedError, seedDemo, type Send } from './seed'
import { withSql, world } from './test-support'

describe('bun run seed', () => {
  it('fills an empty database with five years of a school and refuses to run twice', async () => {
    const { admin } = await world()
    const send: Send = async (method, path, body, allow = []) => {
      const response = await call(path, { method, body, cookie: admin })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok && !allow.includes(response.status)) throw new SeedError(`${method} ${path} → ${response.status}: ${data?.error ?? text}`)
      return { ...data, __status: response.status }
    }
    const result = await seedDemo(send, PASSWORD)
    const count = (query: string) => withSql(sql => sql.exec<{ n: number }>(query).one().n)
    expect(await count('SELECT count(*) AS n FROM schoolpay_academic_years')).toBe(5)
    expect((await (await call('/api/schoolpay/me', { cookie: admin })).json<{ school: { schoolName: string } }>()).school.schoolName).toBe('SMP Cendekia Mandiri')
    expect(await count(`SELECT id AS n FROM schoolpay_academic_years WHERE active = 1`)).toBe(result.yearIds.at(-1))
    // Grade 7 only in the first year; grades 7–9 from the third.
    expect(await count(`SELECT count(DISTINCT grade) AS n FROM schoolpay_classes WHERE year_id = ${result.yearIds[0]}`)).toBe(1)
    expect(await count(`SELECT count(DISTINCT grade) AS n FROM schoolpay_classes WHERE year_id = ${result.yearIds.at(-1)}`)).toBe(3)
    expect(await count('SELECT count(*) AS n FROM schoolpay_students')).toBe(result.students)
    expect(await count("SELECT count(*) AS n FROM schoolpay_students WHERE status = 'lulus'")).toBe(result.graduated)
    expect(await count("SELECT count(*) AS n FROM schoolpay_students WHERE status = 'keluar'")).toBe(result.left)
    expect(result.graduated).toBeGreaterThan(100)
    expect(result.left).toBeGreaterThan(0)
    // Every enrolled student has the year's three invoices.
    expect(await count('SELECT count(*) AS n FROM schoolpay_invoices')).toBe(3 * await count('SELECT count(*) AS n FROM schoolpay_enrollments'))
    expect(await count('SELECT count(*) AS n FROM schoolpay_transactions')).toBe(result.payments)
    expect(await count('SELECT count(*) AS n FROM schoolpay_transactions WHERE voided_at IS NOT NULL')).toBe(result.voids)
    expect(await count('SELECT count(*) AS n FROM schoolpay_savings WHERE transaction_id IS NULL')).toBe(result.deposits + result.withdrawals)
    expect(await count(`SELECT count(*) AS n FROM (SELECT student_id, sum(CASE type WHEN 'deposit' THEN amount ELSE -amount END) AS balance
      FROM schoolpay_savings WHERE voided_at IS NULL GROUP BY student_id) WHERE balance < 0`)).toBe(0)
    expect(await count('SELECT count(*) AS n FROM schoolpay_scholarships')).toBe(result.scholarships)
    // Some graduates and leavers have not taken their savings.
    expect(await count(`SELECT count(*) AS n FROM schoolpay_students s WHERE s.status <> 'aktif'
      AND (SELECT sum(CASE type WHEN 'deposit' THEN amount ELSE -amount END) FROM schoolpay_savings v WHERE v.student_id = s.id AND v.voided_at IS NULL) > 0`)).toBeGreaterThan(0)
    expect(await count('SELECT count(*) AS n FROM schoolpay_guardians')).toBe(2)
    // Arrears in the current year; overpayment, if any, only there.
    const lines = `schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_payment_types t ON t.id = i.type_id`
    expect(await count(`SELECT count(*) AS n FROM ${lines} WHERE t.year_id = ${result.yearIds.at(-1)} AND l.paid < l.tariff`)).toBeGreaterThan(0)
    expect(await count(`SELECT count(*) AS n FROM ${lines} WHERE t.year_id <> ${result.yearIds.at(-1)} AND l.paid > l.tariff`)).toBe(0)
    await expect(seedDemo(send, PASSWORD)).rejects.toThrow('Sudah ada tahun ajaran')
  }, 600_000)
})
