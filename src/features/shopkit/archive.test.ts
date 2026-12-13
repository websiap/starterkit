import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Product, ProductSummary, StockRow } from './contract'
import type { AdminOrder } from './order'
import { productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = '/api/admin/shopkit/products'
const codes = async (query = '') => (await (await call(`${api}${query}`, { cookie: admin })).json<ListPage<ProductSummary>>()).items.map((p) => p.code)

describe('product archive', () => {
  it('deletes a product no order names, and archives one that an order names', async () => {
    const { order, product } = await readyStore(admin, 10)
    const spare = await (await call(api, { method: 'POST', cookie: admin, body: productInput(3, { name: 'Topi' }) })).json<Product>()
    const placed = await order(1)

    expect(await (await call(`${api}/${spare.code}`, { method: 'DELETE', cookie: admin })).json()).toEqual({ ok: true, archived: false })
    expect((await call(`${api}/${spare.code}`, { cookie: admin })).status).toBe(404)

    expect(await (await call(`${api}/${product.code}`, { method: 'DELETE', cookie: admin })).json()).toEqual({ ok: true, archived: true })
    const archived = await (await call(`${api}/${product.code}`, { cookie: admin })).json<Product>()
    expect(archived).toMatchObject({ visibility: 'hidden', archivedAt: expect.any(Number) })
    expect(await codes()).toEqual([])
    expect(await codes('?archived=1')).toEqual([product.code])
    const stock = await (await call('/api/admin/shopkit/inventory', { cookie: admin })).json<ListPage<StockRow>>()
    expect(stock.items).toEqual([])
    expect((await call(`/produk/${archived.slug}`)).status).toBe(404)
    // The order still opens and still names it.
    const detail = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    expect(detail.items[0]!.productCode).toBe(product.code) // a deleted product would leave null

    // Saving the form keeps it hidden until it is restored.
    const { id: _i, code: _c, createdAt: _a, updatedAt: _u, archivedAt: _r, ...input } = archived
    expect((await (await call(`${api}/${product.code}`, { method: 'PUT', cookie: admin, body: { ...input, visibility: 'public' } })).json<Product>()).visibility).toBe('hidden')

    const restored = await (await call(`${api}/${product.code}/restore`, { method: 'POST', cookie: admin })).json<Product>()
    expect(restored).toMatchObject({ archivedAt: null, visibility: 'hidden' })
    expect(await codes()).toEqual([product.code])
    expect(await codes('?archived=1')).toEqual([])
    expect((await call(`${api}/P-nope1/restore`, { method: 'POST', cookie: admin })).status).toBe(404)
  })
})
