import { describe, expect, it } from 'vitest'
import type { BusinessProfile } from '@/features/ledger/profile'
import { billPrintHtml, billPrintTitle } from './bill-print'
import type { Bill } from './contract'

const profile: BusinessProfile = { name: 'PT Maju Bersama', address: 'Jl. Merdeka 1', phone: '', email: '', npwp: '', bank: 'BCA 123456', footer: 'Terima kasih', logo: '' }
const vendor = { address: 'Jl. Pemasok 9', npwp: '01.111.222.3-444.000', phone: '' }
const fmt = { money: (value: number) => `Rp ${value.toLocaleString('id-ID')}`, date: (date: string) => date }

function bill(over: Partial<Bill> = {}): Bill {
  return {
    id: 1, number: 'TG-00001', contact_id: 3, contact_name: 'PT Sumber <Makmur>', vendor_reference: 'INV/77', date: '2026-02-10', due_date: '2026-02-24', total: 111_000, balance: 111_000, payment_count: 0, status: 'unpaid', overdue: false,
    currency_code: 'IDR', exchange_rate: '1', notes: 'Barang diterima lengkap', prices_include_tax: false, discount_kind: 'percent', discount_value: 0, subtotal: 100_000, discount_total: 0, adjustment: 0, tax_total: 11_000,
    paid_total: 0, credited_total: 0, payments: [], credits: [], version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null,
    lines: [{ line_no: 1, item_id: null, item_name: null, description: 'Bahan baku', account_id: 6, account_code: '6-10000', account_name: 'Beban', quantity: 2000, unit_price: 50_000, discount_rate: 0, tax_rate_id: 1, tax_name: 'PPN 11%', tax_rate: 1100, amount: 100_000 }],
    totals: { groups: [{ rate: 1100, base: 100_000, tax: 11_000 }], netTotal: 100_000, taxTotal: 11_000, discountTotal: 0, subtotal: 100_000, total: 111_000, adjustment: 0 },
    ...over,
  }
}
const html = (over: Partial<Bill> = {}) => billPrintHtml({ bill: bill(over), profile, vendor }, fmt)

describe('billPrintHtml', () => {
  it('shows the business, the vendor, the vendor\'s own number, the lines, and the totals, with everything escaped', () => {
    const out = html()
    for (const text of ['PT Maju Bersama', 'TAGIHAN PEMBELIAN', 'TG-00001', 'Dari', 'PT Sumber &lt;Makmur&gt;', 'Jl. Pemasok 9', 'NPWP 01.111.222.3-444.000', 'No. faktur pemasok', 'INV/77', '2026-02-24',
      'Bahan baku', 'Pajak 11%', 'Rp 111.000', 'Barang diterima lengkap', 'Terima kasih']) expect(out, text).toContain(text)
    expect(out).not.toContain('<Makmur>')
    for (const text of ['Pembayaran ke', 'BCA 123456', 'Syarat dan ketentuan', 'DRAF', 'LUNAS', 'Sisa tagihan']) expect(out, text).not.toContain(text)
  })

  it('marks a draft and a paid bill, and shows what was paid and credited with what is left', () => {
    expect(html({ status: 'draft' })).toContain('DRAF')
    expect(html({ status: 'paid', paid_total: 111_000, balance: 0 })).toContain('LUNAS')
    const part = html({ status: 'partial', paid_total: 30_000, credited_total: 10_000, balance: 71_000 })
    for (const text of ['Dibayar', '−Rp 30.000', 'Dikreditkan', '−Rp 10.000', 'Sisa tagihan', 'Rp 71.000']) expect(part, text).toContain(text)
  })

  it('names the window after the bill, the vendor, and the business', () => {
    expect(billPrintTitle({ number: 'TG-00001', contact_name: 'PT Sumber' }, 'PT Maju')).toBe('TG-00001 PT Sumber PT Maju')
  })
})
