import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE, upstream } from './region-data.sample'
import type { Courier, CourierRateView, CourierSummary, ShippingOption, ShippingSettings } from './shipping'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const C = '/api/admin/shopkit/couriers'
const S = '/api/admin/shopkit/shipping'
let admin = ''
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  upstream()
  await call('/api/admin/shopkit/regions/sync', { method: 'POST', cookie: admin })
  vi.restoreAllMocks()
})
afterEach(() => { vi.restoreAllMocks() })

const kurirKota = {
  name: 'Kurir Kota', mode: 'checkout', note: 'Dikirim sore hari.', image: null, hidden: false,
  rates: [
    { region: '', kind: 'per_kg', price: 30_000, estimate: '3-5 hari' },
    { region: '35', kind: 'per_kg', price: 15_000, estimate: '2-3 hari' },
    { region: '35.78', kind: 'flat', price: 10_000, estimate: '1 hari' },
  ],
}
const create = async (body: unknown) => {
  const response = await call(C, { method: 'POST', cookie: admin, body })
  expect(response.status).toBe(201)
  return response.json<Courier>()
}
const quote = async (district: string, grams: number) =>
  (await call(`${S}/quote?district=${district}&grams=${grams}`, { cookie: admin })).json<ShippingOption[]>()

describe('custom couriers', () => {
  it('quotes the most specific rate for the buyer’s kecamatan, with the store’s rounding', async () => {
    const courier = await create(kurirKota)
    expect(courier).toMatchObject({ name: 'Kurir Kota', mode: 'checkout', rates: kurirKota.rates })
    await create({ name: 'Ongkir Dihitung Staf', mode: 'staff', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 0, estimate: '' }] })
    await create({ ...kurirKota, name: 'Kurir Rahasia', hidden: true })

    expect((await quote('35.78.01', 1300)).map((o) => [o.name, o.cost, o.estimate])).toEqual([['Kurir Kota', 10_000, '1 hari'], ['Ongkir Dihitung Staf', null, '']])
    expect((await quote('35.07.23', 1300))[0]).toMatchObject({ cost: 30_000, estimate: '2-3 hari' })
    expect((await quote('11.01.01', 1300))[0]).toMatchObject({ cost: 60_000 })

    expect((await call(S, { method: 'PUT', cookie: admin, body: { weightRounding: 'tolerance', pickup: true, pickupNote: 'Senin–Sabtu 09.00–17.00' } })).status).toBe(200)
    const options = await quote('11.01.01', 1300)
    expect(options[0]).toMatchObject({ cost: 30_000 })
    expect(options.at(-1)).toEqual({ courierId: null, name: 'Ambil di Toko', note: 'Senin–Sabtu 09.00–17.00', image: null, cost: 0, estimate: '', pickup: true })
    expect(await (await call(S, { cookie: admin })).json<ShippingSettings>()).toEqual({ weightRounding: 'tolerance', pickup: true, pickupNote: 'Senin–Sabtu 09.00–17.00' })
  })

  it('shows each rate with its region name, and flags a region the data no longer has', async () => {
    const courier = await create(kurirKota)
    const rates = async () => (await (await call(`${C}/${courier.id}`, { cookie: admin })).json<Omit<Courier, 'rates'> & { rates: CourierRateView[] }>()).rates
    expect((await rates()).map((r) => [r.label, r.missing])).toEqual([['Seluruh Indonesia', false], ['Jawa Timur', false], ['Kota Surabaya, Jawa Timur', false]])

    upstream({ ...SAMPLE, regencies: SAMPLE.regencies.filter((r) => r[0] !== '35.78'), districts: SAMPLE.districts.filter((d) => !String(d[0]).startsWith('35.78')) }, { version: 'v2', etag: 'W/"e2"' })
    await call('/api/admin/shopkit/regions/sync', { method: 'POST', cookie: admin })
    expect((await rates())[2]).toMatchObject({ region: '35.78', label: '35.78', missing: true })
    expect((await (await call(C, { cookie: admin })).json<CourierSummary[]>())[0]).toMatchObject({ rates: 3, missing: 1 })
  })

  it('refuses unknown regions, duplicates, and missing prices', async () => {
    const bad = async (patch: Record<string, unknown>) => {
      const response = await call(C, { method: 'POST', cookie: admin, body: { ...kurirKota, ...patch } })
      expect(response.status).toBe(422)
      return (await response.json<{ errors: Record<string, string> }>()).errors
    }
    expect(await bad({ rates: [{ region: '99', kind: 'flat', price: 1, estimate: '' }] })).toEqual({ rates: 'Wilayah 99 tidak ada di data wilayah.' })
    expect(await bad({ rates: [kurirKota.rates[0], kurirKota.rates[0]] })).toEqual({ rates: 'Wilayah ke-2 sudah ada di daftar.' })
    expect(await bad({ rates: [{ region: '', kind: 'flat', price: null, estimate: '' }] })).toEqual({ rates: 'Wilayah ke-1 tidak valid.' })
    expect(await bad({ name: '' })).toEqual({ name: expect.any(String) })
  })

  it('edits and deletes couriers, and is for staff only', async () => {
    const courier = await create(kurirKota)
    const edited = await call(`${C}/${courier.id}`, { method: 'PUT', cookie: admin, body: { ...kurirKota, name: 'Kurir Kota Express', rates: [kurirKota.rates[0]] } })
    expect(await edited.json()).toMatchObject({ name: 'Kurir Kota Express', rates: [kurirKota.rates[0]] })
    expect((await call(`${C}/${courier.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${C}/${courier.id}`, { cookie: admin })).status).toBe(404)
    const member = await accountSession(admin, 'kasir')
    expect((await call(C, { cookie: member })).status).toBe(403)
    expect((await call(`${S}/quote?district=35.78.01&grams=100`, { cookie: member })).status).toBe(403)
  })
})
