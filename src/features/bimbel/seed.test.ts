import { describe, expect, it } from 'vitest'
import { PASSWORD, call } from '../../../tests/helpers'
import { SeedError, seedDemo, type Send } from './seed'
import { withSql, world } from './test-support'

describe('bun run seed', () => {
  it('fills an empty database with demo data and refuses to run twice', async () => {
    const { admin } = await world()
    const send: Send = async (method, path, body, allow = []) => {
      const response = await call(path, { method, body, cookie: admin })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok && !allow.includes(response.status)) throw new SeedError(`${method} ${path} → ${response.status}: ${data?.error ?? text}`)
      return { ...data, __status: response.status }
    }
    await seedDemo(send, PASSWORD)
    const count = (table: string) => withSql(sql => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)
    expect(await count('bimbel_branches')).toBe(2)
    expect(await count('bimbel_staff')).toBe(2)
    expect(await count('bimbel_teachers')).toBe(8)
    expect(await count('bimbel_students')).toBe(40)
    expect(await count('bimbel_programs')).toBe(2)
    expect(await count('bimbel_sessions')).toBeGreaterThan(10)
    expect(await count('bimbel_invoices')).toBeGreaterThan(60)
    expect(await count('bimbel_payments')).toBeGreaterThan(30)
    expect(await count('bimbel_attendance')).toBeGreaterThan(50)
    expect(await withSql(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE teacher_id IS NOT NULL").one().n)).toBeGreaterThan(20)
    // Everything the seed made is consistent: an invoice's kept total is what was allocated to it, cash matches the receipts.
    expect(await withSql(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_invoices x WHERE x.paid <> (SELECT coalesce(sum(a.amount), 0) FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id WHERE l.invoice_id = x.id) OR x.paid + x.owed <> x.total').one().n)).toBe(0)
    expect(await withSql(sql => sql.exec<{ a: number; b: number }>("SELECT (SELECT coalesce(sum(amount), 0) FROM bimbel_payments WHERE voided_at IS NULL) AS a, (SELECT coalesce(sum(amount), 0) FROM bimbel_cash WHERE source = 'pembayaran' AND voided_at IS NULL) AS b").one())).toSatisfy((row: { a: number; b: number }) => row.a === row.b)
    expect((await call('/api/bimbel/dashboard', { cookie: admin })).status).toBe(200)
    await expect(seedDemo(send, PASSWORD)).rejects.toThrow('Sudah ada cabang')
    expect(await count('bimbel_branches')).toBe(2)
  }, 60_000)
})
