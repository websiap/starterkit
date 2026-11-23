import { describe, expect, it } from 'vitest'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { CreditNote, Estimate, Invoice, Receipt } from './contract'
import { creditNotePrintHtml, estimatePrintHtml, invoicePrintHtml, invoicePrintTitle, receiptPrintHtml } from './invoice-print'

const profile: BusinessProfile = { name: 'PT Maju Bersama', address: 'Jl. Merdeka 1\nBandung', phone: '022-123', email: 'info@maju.test', npwp: '01.234.567.8-901.000', bank: 'BCA 123456 a.n. PT Maju', footer: 'Terima kasih', logo: '' }
const customer = { address: 'Jl. Sudirman 5', npwp: '', phone: '0812-555' }
const fmt = { money: (value: number) => `Rp ${value.toLocaleString('id-ID')}`, date: (date: string) => date }

function invoice(over: Partial<Invoice> = {}): Invoice {
  return {
    id: 1, number: 'INV-00001', contact_id: 3, contact_name: 'PT Pelanggan', date: '2026-02-10', due_date: '2026-02-24', reference: 'PO-77', total: 111_000, balance: 111_000, payment_count: 0, status: 'unpaid', overdue: false, sent_at: null,
    currency_code: 'IDR', exchange_rate: '1', notes: 'Mohon dibayar tepat waktu', terms: 'Bayar 14 hari', prices_include_tax: false, discount_kind: 'percent', discount_value: 0, subtotal: 100_000, discount_total: 0, adjustment: 0, tax_total: 11_000,
    paid_total: 0, credited_total: 0, written_off_total: 0, shared: false, viewed_at: null, estimate_id: null, estimate_number: null, payments: [], credits: [], write_offs: [], version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null,
    lines: [{ line_no: 1, item_id: null, item_name: null, description: 'Jasa konsultasi', account_id: 4, account_code: '4-10000', account_name: 'Pendapatan Jasa', quantity: 1500, unit_price: 66_667, discount_rate: 0, tax_rate_id: 1, tax_name: 'PPN 11%', tax_rate: 1100, amount: 100_000 }],
    totals: { groups: [{ rate: 1100, base: 100_000, tax: 11_000 }], netTotal: 100_000, taxTotal: 11_000, discountTotal: 0, subtotal: 100_000, total: 111_000, adjustment: 0 },
    ...over,
  }
}
const html = (over: Partial<Invoice> = {}, p = profile) => invoicePrintHtml({ invoice: invoice(over), profile: p, customer }, fmt)

describe('invoicePrintHtml', () => {
  it('shows the business, the customer, the dates, the lines, and the totals', () => {
    const out = html()
    for (const text of ['PT Maju Bersama', 'Jl. Merdeka 1', '022-123 · info@maju.test', 'NPWP 01.234.567.8-901.000', 'INV-00001', 'PT Pelanggan', 'Jl. Sudirman 5', 'PO-77', '2026-02-24',
      'Jasa konsultasi', '1,5', '11%', 'Pajak 11%', 'Rp 111.000', 'Mohon dibayar tepat waktu', 'Bayar 14 hari', 'BCA 123456 a.n. PT Maju', 'Terima kasih']) expect(out, text).toContain(text)
  })

  it('leaves out what is empty or does not apply', () => {
    const out = html({ notes: '', terms: '', reference: '' }, { ...profile, bank: '', footer: '', address: '', npwp: '' })
    for (const text of ['Catatan', 'Syarat dan ketentuan', 'Pembayaran ke', 'Referensi', '<footer>', 'NPWP', 'Dibayar', 'Sisa tagihan', 'DRAF', 'LUNAS', '<img']) expect(out, text).not.toContain(text)
  })

  it('marks a draft and a paid invoice, and shows the logo', () => {
    expect(html({ status: 'draft' })).toContain('DRAF')
    const paid = html({ status: 'paid', paid_total: 111_000, balance: 0 })
    expect(paid).toContain('LUNAS')
    expect(paid).not.toContain('Pembayaran ke')
    expect(html({}, { ...profile, logo: 'data:image/png;base64,AAAA' })).toContain('<img src="data:image/png;base64,AAAA"')
  })

  it('shows what was settled and what is left, for a partly paid invoice', () => {
    const out = html({ status: 'partial', paid_total: 40_000, credited_total: 10_000, balance: 61_000 })
    for (const text of ['Dibayar', '−Rp 40.000', 'Dikreditkan', 'Sisa tagihan', 'Rp 61.000']) expect(out, text).toContain(text)
  })

  it('never shows a write-off: the customer still owes it, and a written-off invoice is not stamped paid', () => {
    const partly = html({ status: 'partial', paid_total: 40_000, written_off_total: 11_000, balance: 60_000 })
    expect(partly).not.toContain('Dihapus')
    expect(partly).toContain('Rp 71.000')
    const whole = html({ status: 'paid', written_off_total: 111_000, balance: 0 })
    expect(whole).not.toContain('LUNAS')
    expect(whole).not.toContain('Dihapus')
  })

  it('shows a discount, an adjustment, and the tax base', () => {
    const out = html({ discount_kind: 'percent', discount_value: 500, adjustment: -12, totals: { ...invoice().totals, discountTotal: 5_000, adjustment: -12 } })
    for (const text of ['Diskon (5%)', '−Rp 5.000', 'Dasar pengenaan pajak', 'Penyesuaian']) expect(out, text).toContain(text)
  })

  it('escapes every value, so a name cannot add markup', () => {
    const out = invoicePrintHtml({ invoice: invoice({ contact_name: '<script>alert(1)</script>', notes: '"><img src=x onerror=alert(2)>' }), profile: { ...profile, name: '<b>PT</b>', logo: 'data:image/png;base64,AAAA"onerror="alert(3)' }, customer: { ...customer, address: '<i>x</i>' } }, fmt)
    expect(out).not.toMatch(/<script>|<b>PT|<i>x|<img src=x/)
    expect(out).not.toContain('"onerror="alert(3)')
    expect(out).toContain('&lt;script&gt;')
  })
})

describe('estimatePrintHtml', () => {
  const estimate = (over: Partial<Estimate> = {}): Estimate => {
    const base = invoice()
    return {
      id: 1, number: 'PN-00001', contact_id: 3, contact_name: 'PT Pelanggan', date: '2026-02-10', expiry_date: '2026-03-12', reference: 'RFQ-1', total: 111_000, status: 'sent', expired: false, converted_invoice_id: null,
      currency_code: 'IDR', exchange_rate: '1', notes: 'Berlaku 30 hari', terms: '', prices_include_tax: false, discount_kind: 'percent', discount_value: 0, subtotal: 100_000, discount_total: 0, adjustment: 0, tax_total: 11_000,
      sent_at: null, shared: false, viewed_at: null, converted_invoice_number: null, version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null, lines: base.lines, totals: base.totals, ...over,
    }
  }
  const out = (over: Partial<Estimate> = {}) => estimatePrintHtml({ estimate: estimate(over), profile, customer }, fmt)

  it('is titled Penawaran, shows how long it is valid, and has no payment details', () => {
    const html = out()
    for (const text of ['PENAWARAN', 'PN-00001', 'Untuk', 'Berlaku sampai', '2026-03-12', 'PT Pelanggan', 'Jasa konsultasi', 'Rp 111.000', 'Berlaku 30 hari']) expect(html, text).toContain(text)
    for (const text of ['FAKTUR', 'Jatuh tempo', 'Pembayaran ke', 'Sisa tagihan', 'LUNAS']) expect(html, text).not.toContain(text)
  })

  it('marks a draft', () => {
    expect(out({ status: 'draft' })).toContain('DRAF')
    expect(out({ status: 'accepted' })).not.toContain('DRAF')
  })
})

describe('receiptPrintHtml', () => {
  const receipt = (over: Partial<Receipt> = {}): Receipt => {
    const base = invoice()
    return {
      id: 1, number: 'KW-00001', contact_id: null, contact_name: null, date: '2026-02-10', deposit_account_id: 5, deposit_account_name: '1-10001 Kas', reference: 'KASIR-1', total: 111_000,
      currency_code: 'IDR', exchange_rate: '1', notes: '', terms: '', prices_include_tax: false, discount_kind: 'percent', discount_value: 0, subtotal: 100_000, discount_total: 0, adjustment: 0, tax_total: 11_000,
      version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null, lines: base.lines, totals: base.totals, ...over,
    }
  }
  const out = (over: Partial<Receipt> = {}) => receiptPrintHtml({ receipt: receipt(over), profile, customer: { address: '', npwp: '', phone: '' } }, fmt)

  it('is a paid receipt for a walk-in customer, with where the money went and no payment details', () => {
    const html = out()
    for (const text of ['KUITANSI', 'KW-00001', 'LUNAS', 'Diterima dari', 'Pelanggan umum', 'Diterima di', '1-10001 Kas', 'KASIR-1', 'Rp 111.000']) expect(html, text).toContain(text)
    for (const text of ['FAKTUR', 'Jatuh tempo', 'Pembayaran ke', 'Sisa tagihan']) expect(html, text).not.toContain(text)
  })

  it('names the customer when there is one', () => {
    expect(out({ contact_id: 3, contact_name: 'PT Pelanggan' })).toContain('PT Pelanggan')
  })
})

describe('creditNotePrintHtml', () => {
  const creditNote = (over: Partial<CreditNote> = {}): CreditNote => {
    const base = invoice()
    return {
      id: 1, number: 'NK-00001', contact_id: 3, contact_name: 'PT Pelanggan', date: '2026-02-20', reference: 'Retur INV-00001', total: 111_000, applied_total: 0, refunded_total: 0, balance: 111_000,
      currency_code: 'IDR', exchange_rate: '1', notes: '', terms: '', prices_include_tax: false, discount_kind: 'percent', discount_value: 0, subtotal: 100_000, discount_total: 0, adjustment: 0, tax_total: 11_000,
      version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null, lines: base.lines, totals: base.totals, allocations: [], refunds: [], ...over,
    }
  }
  const out = (over: Partial<CreditNote> = {}) => creditNotePrintHtml({ creditNote: creditNote(over), profile, customer }, fmt)

  it('is titled Nota kredit and shows nothing about payment until something was applied or refunded', () => {
    const html = out()
    for (const text of ['NOTA KREDIT', 'NK-00001', 'Untuk', 'PT Pelanggan', 'Retur INV-00001', 'Rp 111.000']) expect(html, text).toContain(text)
    for (const text of ['FAKTUR', 'Jatuh tempo', 'Pembayaran ke', 'Sisa kredit', 'Diterapkan ke faktur']) expect(html, text).not.toContain(text)
  })

  it('shows what was applied and refunded and what is left', () => {
    const html = out({ applied_total: 60_000, refunded_total: 11_000, balance: 40_000 })
    for (const text of ['Diterapkan ke faktur', '−Rp 60.000', 'Dikembalikan', '−Rp 11.000', 'Sisa kredit', 'Rp 40.000']) expect(html, text).toContain(text)
  })
})

describe('invoicePrintTitle', () => {
  it('names the window after the number, the customer, and the business', () => {
    expect(invoicePrintTitle({ number: 'INV-00001', contact_name: 'PT Pelanggan' }, 'PT Maju')).toBe('INV-00001 PT Pelanggan PT Maju')
    expect(invoicePrintTitle({ number: 'KW-00001', contact_name: null }, 'PT Maju')).toBe('KW-00001 PT Maju')
  })
})
