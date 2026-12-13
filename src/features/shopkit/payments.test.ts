import { beforeEach, describe, expect, it } from 'vitest'
import { applyUniqueCode, pickUniqueCode, type PaymentSettings } from './payment'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

describe('kode unik', () => {
  it('picks a free code from 1 to the maximum, and none when all are taken', () => {
    const random = () => 0.5
    expect(pickUniqueCode(new Set(), 10, random)).toBe(6)
    expect(pickUniqueCode(new Set([6, 7]), 10, random)).toBe(8)
    expect(pickUniqueCode(new Set([6, 7, 8, 9, 10]), 10, random)).toBe(1)
    expect(pickUniqueCode(new Set([1, 2, 3]), 3, random)).toBeNull()
  })

  it('adds or subtracts the code, never below one rupiah', () => {
    expect(applyUniqueCode(150_000, 123, 'add')).toEqual({ uniqueCode: 123, total: 150_123 })
    expect(applyUniqueCode(150_000, 123, 'subtract')).toEqual({ uniqueCode: -123, total: 149_877 })
    expect(applyUniqueCode(100, 123, 'subtract')).toEqual({ uniqueCode: 0, total: 100 })
    expect(applyUniqueCode(150_000, 123, 'off')).toEqual({ uniqueCode: 0, total: 150_000 })
  })
})

describe('payment settings', () => {
  const P = '/api/admin/shopkit/payment'
  let admin = ''
  beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
  const settings: PaymentSettings = {
    bankTransfer: true, instructions: 'Transfer sesuai total, termasuk kode unik.', uniqueCode: 'add', uniqueCodeMax: 500,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '123 456 7890' }, { id: null, bank: 'Mandiri', name: 'Toko Berkah', number: '1300012345678' }],
    cod: true, online: false, codNote: 'Bayar tunai saat barang sampai.',
  }

  it('starts with bank transfer on and no accounts, and saves accounts keeping their ids', async () => {
    expect(await (await call(P, { cookie: admin })).json()).toEqual({ bankTransfer: true, instructions: '', uniqueCode: 'add', uniqueCodeMax: 999, accounts: [], cod: false, codNote: '', online: false, duitku: null })
    const saved = await (await call(P, { method: 'PUT', cookie: admin, body: settings })).json<PaymentSettings>()
    expect(saved).toMatchObject({ ...settings, accounts: settings.accounts.map((a) => ({ ...a, id: expect.any(Number) })) })
    const [bca, mandiri] = saved.accounts
    const next = await (await call(P, { method: 'PUT', cookie: admin, body: { ...saved, accounts: [{ ...mandiri, number: '1300099999999' }, { id: null, bank: 'BRI', name: 'Toko Berkah', number: '0001' }] } })).json<PaymentSettings>()
    expect(next.accounts.map((a) => [a.id, a.bank, a.number])).toEqual([[mandiri!.id, 'Mandiri', '1300099999999'], [expect.any(Number), 'BRI', '0001']])
    expect(next.accounts.some((a) => a.id === bca!.id)).toBe(false)
  })

  it('refuses an incomplete form', async () => {
    const bad = async (patch: Partial<PaymentSettings>) => {
      const response = await call(P, { method: 'PUT', cookie: admin, body: { ...settings, ...patch } })
      expect(response.status).toBe(422)
      return (await response.json<{ errors: Record<string, string> }>()).errors
    }
    expect(await bad({ accounts: [] })).toEqual({ accounts: 'Tambahkan paling tidak satu rekening, atau matikan Transfer Bank.' })
    expect(await bad({ accounts: [{ id: null, bank: '', name: 'x', number: '1' }] })).toEqual({ accounts: 'Rekening ke-1: isi nama bank, nama pemilik, dan nomor rekening.' })
    expect(await bad({ accounts: [{ id: null, bank: 'BCA', name: 'x', number: 'abc' }] })).toEqual({ accounts: 'Rekening ke-1: nomor rekening hanya angka, spasi, dan tanda hubung.' })
    expect(await bad({ uniqueCodeMax: 0 })).toEqual({ uniqueCodeMax: expect.any(String) })
    expect(await bad({ uniqueCode: 'x' as never })).toEqual({ uniqueCode: expect.any(String) })
    // Turning bank transfer off needs no account.
    expect((await call(P, { method: 'PUT', cookie: admin, body: { ...settings, bankTransfer: false, accounts: [] } })).status).toBe(200)
  })

  it('is for staff only', async () => {
    const member = await accountSession(admin, 'kasir')
    expect((await call(P, { cookie: member })).status).toBe(403)
  })
})
