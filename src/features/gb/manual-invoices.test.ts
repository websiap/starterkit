import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { decode } from 'fast-png'
import type { InvoiceDetail, InvoiceRow } from '@/features/gb/invoices/contract'
import type { ListPage } from '@/features/list/contract'
import { applyTransactions } from '@/features/gb/gobiz/server'
import { expireInvoices } from '@/features/gb/invoices/server'
import { pngToRgba } from '@/features/gb/merchants/app/qr-image'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { external, inMain, setupMerchant } from './testing'

const manual = (cookie: string, merchantId: string, body: unknown) => call(`/api/admin/merchants/${merchantId}/invoices`, { method: 'POST', cookie, body })

describe('manual invoices from the dashboard', () => {
  it('creates an invoice with the API rules, marked as a dashboard invoice', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    const response = await manual(cookie, merchant.id, { amount: 25000, label: ' Kopi 2 gelas ' })
    expect(response.status).toBe(201)
    const invoice = await response.json<InvoiceDetail>()
    expect(invoice).toMatchObject({ created_via: 'dashboard', status: 'pending', base_amount: 25000, label: 'Kopi 2 gelas', matched_tx_id: null })
    expect(invoice.total).toBe(25000 + invoice.unique_code)
    expect(invoice.qr_payload).toContain(`54${String(invoice.total).length.toString().padStart(2, '0')}${invoice.total}`)

    // Same merchant, so the API sees it too; the list can filter by source.
    expect((await external(credentials, 'GET', `/api/v1/external/invoices/${invoice.id}`)).status).toBe(200)
    await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 5000 } })
    const list = await (await call(`/api/admin/merchants/${merchant.id}/invoices?source=dashboard`, { cookie })).json<ListPage<InvoiceRow>>()
    expect(list.items.map(row => [row.id, row.created_via])).toEqual([[invoice.id, 'dashboard']])
  })

  it('explains invalid input, a missing GoBiz connection, and an inactive merchant', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const error = async (response: Response) => [response.status, (await response.json<{ error: string }>()).error]
    expect(await error(await manual(cookie, merchant.id, { amount: 500 }))).toEqual([422, 'Nominal minimal Rp1.000.'])
    expect(await error(await manual(cookie, merchant.id, { amount: '5000' }))).toEqual([400, 'Isi nominal dalam rupiah, tanpa koma.'])
    expect((await manual(cookie, merchant.id, { amount: 5000, label: 'x'.repeat(65) })).status).toBe(400)

    await call('/api/admin/gobiz', { method: 'DELETE', cookie }) // the connection is shared: with it gone, every merchant is offline
    expect((await error(await manual(cookie, merchant.id, { amount: 5000 })))[0]).toBe(422)

    await call(`/api/admin/merchants/${merchant.id}`, { method: 'PUT', cookie, body: { name: merchant.name, active: false } })
    expect(await error(await manual(cookie, merchant.id, { amount: 5000 }))).toEqual([422, 'Merchant nonaktif. Aktifkan dulu di tab Umum.'])
  })

  it('is for admins only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'bob', password: PASSWORD, role: 'member' } })
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const bob = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'Permanent-member-123!' } }))
    const { merchant } = await setupMerchant(admin)
    const invoice = await (await manual(admin, merchant.id, { amount: 5000 })).json<InvoiceDetail>()
    expect((await manual(bob, merchant.id, { amount: 5000 })).status).toBe(403)
    expect((await call(`/api/admin/merchants/${merchant.id}/invoices/${invoice.id}`, { cookie: bob })).status).toBe(403)
    expect((await call(`/api/admin/merchants/${merchant.id}/invoices/${invoice.id}/cancel`, { method: 'POST', cookie: bob })).status).toBe(403)
    expect((await call(`/api/admin/merchants/${merchant.id}/invoices/${invoice.id}`, { cookie: admin })).status).toBe(200)
  })

  it('sends no callbacks for dashboard invoices, but still does for API invoices', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    const dashboard = await (await manual(cookie, merchant.id, { amount: 5000 })).json<InvoiceDetail>()
    const dashboardLate = await (await manual(cookie, merchant.id, { amount: 6000 })).json<InvoiceDetail>()
    const api = (await (await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 7000 } })).json<{ data: { id: string; amount: number } }>()).data
    const events = await inMain(sql => {
      const now = Date.now()
      applyTransactions(sql, 'G123456789', [dashboard.total, api.amount].map((amount, i) => ({ id: `tx-${i}`, status: 'SETTLEMENT', amount, time: now, settled: now })), now)
      sql.exec('UPDATE gb_invoices SET expires_at = 1 WHERE id = ?', dashboardLate.id)
      expireInvoices(sql, now)
      return sql.exec<{ event: string; invoice_id: string }>('SELECT event, invoice_id FROM gb_callbacks').toArray()
    })
    expect(events).toEqual([{ event: 'invoice.paid', invoice_id: api.id }])
    expect((await (await call(`/api/admin/merchants/${merchant.id}/invoices/${dashboard.id}`, { cookie })).json<InvoiceDetail>()).status).toBe('paid')
  })

  it('cancels a pending invoice from the dashboard but never a paid one', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const a = await (await manual(cookie, merchant.id, { amount: 5000 })).json<InvoiceDetail>()
    const b = await (await manual(cookie, merchant.id, { amount: 6000 })).json<InvoiceDetail>()
    await inMain(sql => sql.exec("UPDATE gb_invoices SET status = 'paid', paid_at = 1 WHERE id = ?", b.id))
    const cancel = async (id: string) => (await (await call(`/api/admin/merchants/${merchant.id}/invoices/${id}/cancel`, { method: 'POST', cookie })).json<InvoiceDetail>()).status
    expect([await cancel(a.id), await cancel(b.id)]).toEqual(['cancelled', 'paid'])
  })
})

describe('public pay link', () => {
  it('shows a dashboard invoice with its QR, and nothing for API invoices', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie, { name: 'Warung Barokah' })
    const invoice = await (await manual(cookie, merchant.id, { amount: 86500, label: 'Order 231' })).json<InvoiceDetail>()
    const page = await call(`/bayar/${invoice.id}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex')
    const html = await page.text()
    expect(html).toContain('Warung Barokah')
    expect(html).toContain('Order 231')
    expect(html).toContain('Rp' + invoice.total.toLocaleString('id-ID'))
    expect(html).not.toContain(invoice.qr_payload)
    expect(html).not.toContain(merchant.id)

    const png = await call(`/bayar/${invoice.id}/qr.png`)
    expect(png.headers.get('Content-Type')).toBe('image/png')
    const image = pngToRgba(decode(new Uint8Array(await png.arrayBuffer())))
    expect(jsQR(image.data, image.width, image.height)?.data).toBe(invoice.qr_payload)
    expect(await (await call(`/bayar/${invoice.id}/status`)).json()).toEqual({ status: 'pending', paid_at: null })

    const api = (await (await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount: 5000 } })).json<{ data: { id: string } }>()).data
    for (const path of [`/bayar/${api.id}`, `/bayar/${api.id}/qr.png`, `/bayar/${api.id}/status`, '/bayar/inv-tidakada', '/bayar/bukan-id']) expect((await call(path)).status).toBe(404)
  })

  it('stops showing the QR once the invoice is no longer payable', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const invoice = await (await manual(cookie, merchant.id, { amount: 5000 })).json<InvoiceDetail>()
    await call(`/api/admin/merchants/${merchant.id}/invoices/${invoice.id}/cancel`, { method: 'POST', cookie })
    expect((await call(`/bayar/${invoice.id}/qr.png`)).status).toBe(404)
    const html = await (await call(`/bayar/${invoice.id}`)).text()
    expect(html).toContain('dibatalkan penjual')
    expect(html).not.toContain('qr.png')
    expect(await (await call(`/bayar/${invoice.id}/status`)).json()).toEqual({ status: 'cancelled', paid_at: null })
  })
})
