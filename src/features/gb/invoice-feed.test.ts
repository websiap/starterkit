import { describe, expect, it } from 'vitest'
import type { ApiInvoice, InvoiceFeedRow } from '@/features/gb/invoices/contract'
import type { ListPage } from '@/features/list/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { external, setupMerchant } from './testing'

const feed = (cookie: string, query = '') => call(`/api/admin/invoices${query}`, { cookie })
const rows = async (cookie: string, query = '') => (await (await feed(cookie, query)).json<ListPage<InvoiceFeedRow>>()).items

describe('GET /api/admin/invoices (all merchants)', () => {
  it('lists every merchant\'s invoices with the merchant name, and narrows by merchant, status, and search', async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await setupMerchant(cookie, { name: 'Toko Alfa' })
    const b = await setupMerchant(cookie, { name: 'Toko Beta', outlet: null })
    const manual = await (await call(`/api/admin/merchants/${a.merchant.id}/invoices`, { method: 'POST', cookie, body: { amount: 25000, label: 'Kopi' } })).json<{ id: string }>()
    const api = (await (await external(b.credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 86500, label: 'Order 231' } })).json<{ data: ApiInvoice }>()).data
    await call(`/api/admin/merchants/${a.merchant.id}/invoices/${manual.id}/cancel`, { method: 'POST', cookie })

    const all = await rows(cookie)
    expect(all.map(row => [row.id, row.merchant_id, row.merchant_name]).sort()).toEqual([
      [manual.id, a.merchant.id, 'Toko Alfa'], [api.id, b.merchant.id, 'Toko Beta'],
    ].sort())
    expect(Object.keys(all[0]!)).not.toContain('qr_payload')

    expect((await rows(cookie, `?merchant=${b.merchant.id}`)).map(row => row.id)).toEqual([api.id])
    expect((await rows(cookie, `?merchant=${a.merchant.id},${b.merchant.id}`))).toHaveLength(2)
    expect((await rows(cookie, '?merchant=m-tidakada'))).toHaveLength(2) // unknown ids are ignored, like any facet value
    expect((await rows(cookie, '?status=cancelled')).map(row => row.id)).toEqual([manual.id])
    expect((await rows(cookie, '?source=api')).map(row => row.id)).toEqual([api.id])
    expect((await rows(cookie, '?q=beta')).map(row => row.id)).toEqual([api.id]) // merchant name
    expect((await rows(cookie, '?q=kopi')).map(row => row.id)).toEqual([manual.id]) // label
  })

  it('pages and counts across merchants', async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await setupMerchant(cookie, { name: 'Toko Alfa' })
    const b = await setupMerchant(cookie, { name: 'Toko Beta', outlet: null })
    for (const { credentials } of [a, b, a]) await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 10000 } })
    const page = await (await feed(cookie, '?size=2&page=2')).json<ListPage<InvoiceFeedRow>>()
    expect(page.total).toBe(3)
    expect(page.items).toHaveLength(1)
  })

  it('is for admins only', async () => {
    expect((await feed('')).status).toBe(401)
  })
})
