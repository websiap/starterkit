import { describe, expect, it } from 'vitest'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { Expense } from './contract'
import { expensePrintHtml, expensePrintTitle } from './expense-print'

const profile: BusinessProfile = { name: 'PT Maju Bersama', address: 'Jl. Merdeka 1', phone: '', email: '', npwp: '', bank: '', footer: 'Terima kasih', logo: '' }
const payee = { address: 'Jl. Listrik 3', npwp: '', phone: '' }
const fmt = { money: (value: number) => `Rp ${value.toLocaleString('id-ID')}`, date: (date: string) => date }

const expense = (over: Partial<Expense> = {}): Expense => ({
  id: 1, number: 'BY-00001', contact_id: 3, contact_name: 'PT Listrik <Negara>', date: '2026-02-12', payment_account_id: 5, payment_account_name: '1-10100 Kas', reference: 'STRUK-1', total: 111_000,
  currency_code: 'IDR', exchange_rate: '1', notes: 'Tagihan Januari', prices_include_tax: false, subtotal: 100_000, tax_total: 11_000, version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null,
  lines: [{ line_no: 1, item_id: null, item_name: null, description: 'Listrik kantor', account_id: 6, account_code: '6-10000', account_name: 'Beban Listrik', quantity: 1000, unit_price: 100_000, discount_rate: 0, tax_rate_id: 1, tax_name: 'PPN 11%', tax_rate: 1100, amount: 100_000 }],
  totals: { groups: [{ rate: 1100, base: 100_000, tax: 11_000 }], netTotal: 100_000, taxTotal: 11_000, discountTotal: 0, subtotal: 100_000, total: 111_000, adjustment: 0 },
  ...over,
})

describe('expensePrintHtml', () => {
  it('shows the payee, the account paid from, each line with its account, the tax row, and the total, all escaped', () => {
    const out = expensePrintHtml({ expense: expense(), profile, payee }, fmt)
    for (const text of ['BUKTI PENGELUARAN', 'BY-00001', 'Dibayarkan kepada', 'PT Listrik &lt;Negara&gt;', 'Jl. Listrik 3', 'Dibayar dari', '1-10100 Kas', 'STRUK-1', 'Listrik kantor', '6-10000 Beban Listrik', 'kena pajak 11%',
      'Rp 100.000', 'Pajak 11%', 'Rp 11.000', 'Total dibayar', 'Rp 111.000', 'Tagihan Januari', 'Dibuat oleh', 'Diterima oleh']) expect(out, text).toContain(text)
    expect(out).not.toContain('<Negara>')
  })

  it('leaves out the tax row when prices include tax, and the payee block when nobody is named', () => {
    const out = expensePrintHtml({ expense: expense({ prices_include_tax: true, contact_id: null, contact_name: null, total: 100_000, tax_total: 9_009 }), profile, payee: { address: '', npwp: '', phone: '' } }, fmt)
    expect(out).toContain('termasuk pajak 11%')
    for (const text of ['Dibayarkan kepada', 'Pajak 11%</td>', 'Jl. Listrik 3']) expect(out, text).not.toContain(text)
    expect(out).toContain('Dibayar dari')
  })

  it('names the window after the expense, the payee, and the business', () => {
    expect(expensePrintTitle({ number: 'BY-00001', contact_name: 'PT Listrik' }, 'PT Maju')).toBe('BY-00001 PT Listrik PT Maju')
    expect(expensePrintTitle({ number: 'BY-00001', contact_name: null }, 'PT Maju')).toBe('BY-00001 PT Maju')
  })
})
