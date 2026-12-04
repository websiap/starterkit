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
    const { payments, deposits, scholarships } = await seedDemo(send, PASSWORD)
    const count = (table: string) => withSql(sql => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)
    expect(await count('schoolpay_academic_years')).toBe(1)
    expect(await count('schoolpay_classes')).toBe(6)
    expect(await count('schoolpay_students')).toBe(60)
    expect(await count('schoolpay_enrollments')).toBe(60)
    expect(await count('schoolpay_staff')).toBe(1)
    expect(await count('schoolpay_payment_types')).toBe(3)
    expect(await count('schoolpay_invoices')).toBe(180)
    expect(await count('schoolpay_invoice_lines')).toBe(60 * 12 + 120)
    expect(await count('schoolpay_transactions')).toBe(payments)
    expect(await count('schoolpay_savings')).toBe(deposits)
    expect(await count('schoolpay_scholarships')).toBe(scholarships)
    expect(await count('schoolpay_guardians')).toBe(1)
    expect(await withSql(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_invoice_lines WHERE paid > tariff').one().n)).toBe(0)
    await expect(seedDemo(send, PASSWORD)).rejects.toThrow('Sudah ada tahun ajaran')
  }, 60_000)
})
