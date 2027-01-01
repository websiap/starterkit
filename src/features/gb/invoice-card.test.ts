import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { InvoiceRow } from '@/features/gb/invoices/contract'
import { InvoiceCard } from '@/features/gb/invoices/app/InvoiceList'
import { rupiah } from '@/features/gb/merchants/app/format'

const baseInvoice: InvoiceRow = {
  id: 'inv-card12345678',
  label: 'Pesanan Panjang Kopi Robusta Arabika Kemasan 1 Kg Spesial',
  base_amount: 12450000,
  unique_code: 37,
  total: 12450037,
  status: 'pending',
  created_via: 'dashboard',
  created_at: Date.UTC(2027, 0, 1, 10, 0),
  expires_at: Date.UTC(2027, 0, 1, 10, 15),
  paid_at: null,
}

const render = (invoice: InvoiceRow, merchant?: { id: string; name: string }) =>
  renderToStaticMarkup(createElement(StaticRouter, { location: '/admin/invoices' }, createElement(InvoiceCard, { invoice, merchant, onOpen: () => {} })))

describe('InvoiceCard', () => {
  it('renders amount, unique code, status, Manual badge, and merchant link when provided', () => {
    const html = render(baseInvoice, { id: 'm-abc12345', name: 'Toko Kopi Nusantara Sejahtera Cabang Selatan' })
    expect(html).toContain(rupiah.format(baseInvoice.total))
    expect(html).toContain(`${rupiah.format(baseInvoice.base_amount)} + kode 37`)
    expect(html).toContain('Menunggu')
    expect(html).toContain('Manual')
    expect(html).toContain('Toko Kopi Nusantara Sejahtera Cabang Selatan')
    expect(html).toContain('href="/admin/merchants/m-abc12345/invoices"')
    expect(html).toContain(baseInvoice.label)
    expect(html).toContain(baseInvoice.id)
    expect(html).toContain('type="button"')
    expect(html).not.toContain('truncate')
  })

  it('omits Manual badge and merchant link for per-merchant API invoices and handles empty label', () => {
    const html = render({ ...baseInvoice, label: '', status: 'paid', created_via: 'api', paid_at: Date.UTC(2027, 0, 1, 10, 5) })
    expect(html).toContain('Tanpa label')
    expect(html).toContain('Lunas')
    expect(html).not.toContain('Manual')
    expect(html).not.toContain('Merchant</dt>')
  })
})
