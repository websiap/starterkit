import { afterEach, describe, expect, it, vi } from 'vitest'
import { md5 } from '@/features/infaqlink/crypto'
import { exports } from 'cloudflare:workers'
import { ORIGIN, bootstrapAdmin, call } from '../../../tests/helpers'
import { fakeDuitku, inDb, pay } from './testing'

afterEach(() => { vi.restoreAllMocks() })

const A = '203.0.113.7', B = '203.0.113.8'
const used = (key: string, attempts: number, minutes: number) =>
  inDb(sql => { sql.exec('INSERT INTO auth_attempts (key, attempts, reset_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, reset_at = excluded.reset_at', key, attempts, Date.now() + minutes * 60_000 - 1000) })
const attempts = (key: string) => inDb(sql => sql.exec<{ attempts: number }>('SELECT attempts FROM auth_attempts WHERE key = ?', key).toArray()[0]?.attempts ?? 0)

describe('payments per visitor', () => {
  it('stops at the limit, says how long to wait, and leaves other visitors alone', async () => {
    const duitku = await fakeDuitku()
    await used(`infaq-payment:${A}`, 199, 7)
    expect((await pay({}, A)).status).toBe(200)
    const calls = duitku.mock.calls.length
    const refused = await pay({}, A)
    expect(refused.status).toBe(429)
    expect(await refused.json()).toEqual({ success: false, error: 'Terlalu banyak pembayaran dibuat dari jaringan internet ini. Coba lagi dalam 7 menit.' })
    expect(duitku.mock.calls.length).toBe(calls)
    expect((await pay({}, B)).status).toBe(200)
    await used(`infaq-payment:${A}`, 200, 0)
    expect((await pay({}, A)).status).toBe(200)
  })

  it('holds when many requests arrive at once', async () => {
    await fakeDuitku()
    await used(`infaq-payment:${A}`, 195, 7)
    const results = await Promise.all(Array.from({ length: 12 }, () => pay({}, A)))
    expect(results.filter(r => r.status === 200)).toHaveLength(5)
  })

  it('does not count a refused amount, and never limits the status or the callback of Duitku', async () => {
    await fakeDuitku()
    await pay({ amount: 1 }, A)
    expect(await attempts(`infaq-payment:${A}`)).toBe(0)
    const { merchantOrderId } = await (await pay({}, A)).json<{ merchantOrderId: string }>()
    await used(`infaq-payment:${A}`, 200, 7)
    const fields = { merchantCode: 'TEST01', merchantOrderId, amount: '10000', resultCode: '00', signature: await md5('TEST01' + '10000' + merchantOrderId + '0123456789abcdef') }
    expect((await exports.default.fetch(new Request(ORIGIN + '/api/webhook/duitku', { method: 'POST', headers: { 'CF-Connecting-IP': A }, body: new URLSearchParams(fields) }))).status).toBe(200)
    expect(await (await call(`/api/payment-status/${merchantOrderId}`, { ip: A })).json()).toMatchObject({ status: 'paid' })
  })
})

describe('voucher tries per visitor', () => {
  const redeem = (voucherCode: string, ip = A) => pay({ flow: 'voucher', voucherCode }, ip)

  it('counts wrong codes only, and refuses also a right code once the limit is reached', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/voucher', { method: 'POST', cookie, body: { code: 'BENAR' } })
    expect((await redeem('BENAR')).status).toBe(200)
    expect(await attempts(`infaq-voucher:${A}`)).toBe(0)
    for (let i = 0; i < 20; i++) expect((await redeem(`SALAH-${i}`)).status).toBe(400)
    const refused = await redeem('BENAR')
    expect(refused.status).toBe(429)
    expect((await refused.json<{ error: string }>()).error).toBe('Terlalu banyak kode voucher yang salah. Coba lagi dalam 15 menit.')
    expect((await redeem('BENAR', B)).status).toBe(200)
    await fakeDuitku()
    expect((await pay({}, A)).status).toBe(200)
  })
})
