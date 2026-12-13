import { beforeEach, describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { SpecTable } from './spec'
import { productInput } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = '/api/admin/shopkit/specs'
const katun = { name: 'Kaos Katun', rows: [{ label: 'Bahan', value: 'Katun combed 30s' }, { label: '', value: '' }, { label: 'Perawatan', value: 'Cuci <dingin>' }] }

describe('Spesifikasi Produk', () => {
  it('keeps named tables, skips blank rows, and refuses half rows and taken names', async () => {
    expect(await (await call(api, { method: 'POST', cookie: admin, body: { name: 'X', rows: [{ label: 'Bahan', value: '' }] } })).json())
      .toEqual({ errors: { rows: expect.any(String) } })
    const table = await (await call(api, { method: 'POST', cookie: admin, body: katun })).json<SpecTable>()
    expect(table).toMatchObject({ name: 'Kaos Katun', rows: [{ label: 'Bahan', value: 'Katun combed 30s' }, { label: 'Perawatan', value: 'Cuci <dingin>' }], products: 0 })
    expect((await call(api, { method: 'POST', cookie: admin, body: { ...katun, name: 'kaos katun' } })).status).toBe(422)
    const renamed = await (await call(`${api}/${table.id}`, { method: 'PUT', cookie: admin, body: { name: 'Katun', rows: [{ label: 'Bahan', value: 'Katun' }] } })).json<SpecTable>()
    expect(renamed.rows).toEqual([{ label: 'Bahan', value: 'Katun' }])
    expect((await call(api)).status).toBe(401)
  })

  it('shows the chosen table on the product page, escaped, and nothing once it is deleted', async () => {
    const table = await (await call(api, { method: 'POST', cookie: admin, body: katun })).json<SpecTable>()
    expect((await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(5, { specTableId: 999 }) })).status).toBe(422)
    const product = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(5, { specTableId: table.id }) })).json<Product>()
    expect(product.specTableId).toBe(table.id)
    expect((await (await call(api, { cookie: admin })).json<SpecTable[]>())[0]!.products).toBe(1)

    const page = await (await call(`/produk/${product.slug}`)).text()
    expect(page).toContain('Spesifikasi')
    expect(page).toContain('Katun combed 30s')
    expect(page).toContain('Cuci &lt;dingin&gt;')

    expect((await call(`${api}/${table.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await (await call(`/api/admin/shopkit/products/${product.code}`, { cookie: admin })).json<Product>()).specTableId).toBeNull()
    expect(await (await call(`/produk/${product.slug}`)).text()).not.toContain('Katun combed 30s')
  })
})
