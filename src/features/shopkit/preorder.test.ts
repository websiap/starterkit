import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings, Product } from './contract'
import { productInput } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const PRODUCTS = '/api/admin/shopkit/products'
const GENERAL = '/api/admin/shopkit/general'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const create = (extra: Record<string, unknown>) => call(PRODUCTS, { method: 'POST', cookie: admin, body: productInput(5, extra) })
const errorsOf = async (response: Response) => (await response.json<{ errors?: Record<string, string> }>()).errors

describe('pre-order setting', () => {
  it('is off by default, saved on General, and public for the storefront and the product form', async () => {
    const initial = await (await call(GENERAL, { cookie: admin })).json<GeneralSettings>()
    expect(initial.preorder).toBe(false)
    const saved = await call(GENERAL, { method: 'PUT', cookie: admin, body: { ...initial, preorder: true } })
    expect(await saved.json()).toMatchObject({ preorder: true })
    expect((await (await call('/api/auth/settings')).json<Record<string, unknown>>())['shopkit.preorder']).toBe(true)
  })
})

describe('pre-order products', () => {
  it('saves a processing time or a ready date, and clears it', async () => {
    const days = await (await create({ preorder: { days: 14 } })).json<Product>()
    expect(days.preorder).toEqual({ days: 14 })
    expect((await (await call(`${PRODUCTS}/${days.code}`, { cookie: admin })).json<Product>()).preorder).toEqual({ days: 14 })

    const date = await (await create({ name: 'Buku', preorder: { date: '2027-01-31' } })).json<Product>()
    expect(date.preorder).toEqual({ date: '2027-01-31' })

    const cleared = await call(`${PRODUCTS}/${date.code}`, { method: 'PUT', cookie: admin, body: productInput(5, { name: 'Buku', preorder: null }) })
    expect((await cleared.json<Product>()).preorder).toBeNull()
    expect((await (await create({ name: 'Ready' })).json<Product>()).preorder).toBeNull()
  })

  it('keeps the estimate when the feature is off (the form only hides it)', async () => {
    const product = await (await create({ preorder: { days: 3 } })).json<Product>()
    expect((await (await call(GENERAL, { cookie: admin })).json<GeneralSettings>()).preorder).toBe(false)
    expect((await (await call(`${PRODUCTS}/${product.code}`, { cookie: admin })).json<Product>()).preorder).toEqual({ days: 3 })
  })

  it('refuses a bad estimate, both kinds at once, and a digital pre-order', async () => {
    for (const preorder of [{ days: 0 }, { days: 366 }, { days: 1.5 }, { date: '2027-02-30' }, { date: '31-01-2027' }, { date: '' }, { days: 3, date: '2027-01-31' }, {}, 'x']) {
      const response = await create({ preorder })
      expect(response.status, JSON.stringify(preorder)).toBe(422)
      expect(await errorsOf(response)).toEqual({ preorder: expect.stringContaining('waktu proses') })
    }
    const digital = await create({ preorder: { days: 3 }, trackStock: false, digital: true, digitalNote: 'Link dikirim.', weightRules: [{ opts: [], grams: 0 }] })
    expect(await errorsOf(digital)).toEqual({ preorder: 'Produk digital tidak bisa pre-order.' })
  })
})
