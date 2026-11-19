import { describe, expect, it } from 'vitest'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { PaymentMade } from './contract'
import { paymentMadePrintHtml, paymentMadePrintTitle } from './payment-print'

const profile: BusinessProfile = { name: 'PT Maju Bersama', address: 'Jl. Merdeka 1', phone: '', email: '', npwp: '', bank: 'BCA 123', footer: 'Terima kasih', logo: '' }
const vendor = { address: 'Jl. Pemasok 9', npwp: '', phone: '0812-1' }
const fmt = { money: (value: number) => `Rp ${value.toLocaleString('id-ID')}`, date: (date: string) => date }

const payment = (over: Partial<PaymentMade> = {}): PaymentMade => ({
  id: 1, number: 'BT-00001', contact_id: 3, contact_name: 'PT Sumber <Makmur>', date: '2026-02-15', payment_account_id: 5, payment_account_name: '1-10200 Bank BCA', reference: 'TRF-9', amount: 120_000, unapplied: 20_000,
  fee: 0, fee_account_id: null, fee_account_name: null, currency_code: 'IDR', exchange_rate: '1', notes: 'Pelunasan', version: 1, created_at: '', created_by_name: null, updated_at: '', updated_by_name: null,
  allocations: [{ bill_id: 7, bill_number: 'TG-00007', amount: 70_000 }, { bill_id: null, bill_number: null, amount: 30_000 }],
  ...over,
})

describe('paymentMadePrintHtml', () => {
  it('shows who was paid, from which account, what it was for, the total, and the signature boxes, all escaped', () => {
    const out = paymentMadePrintHtml({ payment: payment(), profile, vendor }, fmt)
    for (const text of ['PT Maju Bersama', 'BUKTI PEMBAYARAN', 'BT-00001', 'Dibayarkan kepada', 'PT Sumber &lt;Makmur&gt;', 'Jl. Pemasok 9', 'Dibayar dari', '1-10200 Bank BCA', 'TRF-9', '2026-02-15',
      'Tagihan TG-00007', 'Rp 70.000', 'Saldo awal', 'Rp 30.000', 'Kredit di pemasok', 'Belum dialokasikan ke tagihan', 'Rp 20.000', 'Total dibayar', 'Rp 120.000', 'Pelunasan', 'Dibuat oleh', 'Disetujui oleh', 'Diterima oleh', 'Terima kasih']) expect(out, text).toContain(text)
    expect(out).not.toContain('<Makmur>')
    expect(out).not.toContain('BCA 123')
  })

  it('leaves out the credit row, notes, and reference when there are none', () => {
    const out = paymentMadePrintHtml({ payment: payment({ unapplied: 0, amount: 100_000, notes: '', reference: '' }), profile, vendor }, fmt)
    for (const text of ['Kredit di pemasok', 'Catatan', 'Referensi']) expect(out, text).not.toContain(text)
  })

  it('adds the bank fee as a row and to the total, which is what left the account', () => {
    const out = paymentMadePrintHtml({ payment: payment({ fee: 6_500, fee_account_id: 9, fee_account_name: '6-10700 Beban Administrasi Bank' }), profile, vendor }, fmt)
    for (const text of ['Biaya bank', '6-10700 Beban Administrasi Bank', 'Rp 6.500', 'Rp 126.500']) expect(out, text).toContain(text)
    expect(paymentMadePrintHtml({ payment: payment(), profile, vendor }, fmt)).not.toContain('Biaya bank')
  })

  it('names the window after the payment, the vendor, and the business', () => {
    expect(paymentMadePrintTitle({ number: 'BT-00001', contact_name: 'PT Sumber' }, 'PT Maju')).toBe('BT-00001 PT Sumber PT Maju')
  })
})
