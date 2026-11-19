import { describe, expect, it } from 'vitest'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { BankTransaction } from './contract'
import { transactionPrintHtml, transactionPrintTitle } from './transaction-print'

const profile: BusinessProfile = { name: 'PT Maju Bersama', address: 'Jl. Merdeka 1', phone: '', email: '', npwp: '', bank: '', footer: '', logo: '' }
const party = { address: 'Jl. Pasar 2', npwp: '', phone: '' }
const fmt = { money: (value: number) => `Rp ${value.toLocaleString('id-ID')}`, date: (date: string) => date }

const transaction = (over: Partial<BankTransaction> = {}): BankTransaction => ({
  id: 1, number: 'KB-00001', kind: 'money_out', date: '2026-03-10', account_id: 2, account_name: '1-10001 Kas', counter_account_id: 9, counter_account_name: '6-10700 Beban Administrasi Bank',
  contact_id: 4, contact_name: 'Toko <ATK>', amount: 50_000, reference: 'NOTA-9', memo: 'Alat tulis', currency_code: 'IDR', exchange_rate: '1', version: 1,
  created_at: '', created_by_name: null, updated_at: '', updated_by_name: null, ...over,
})

describe('transactionPrintHtml', () => {
  it('prints money out as BUKTI KAS KELUAR with the payee, the account, the counter account, and the amount, escaped', () => {
    const out = transactionPrintHtml({ transaction: transaction(), profile, party }, fmt)
    for (const text of ['BUKTI KAS KELUAR', 'KB-00001', 'Dibayarkan kepada', 'Toko &lt;ATK&gt;', 'Jl. Pasar 2', 'Dibayar dari', '1-10001 Kas', 'Alat tulis', '6-10700 Beban Administrasi Bank', 'NOTA-9', 'Uang keluar', 'Total dibayar', 'Rp 50.000', 'Diterima oleh'])
      expect(out, text).toContain(text)
    expect(out).not.toContain('<ATK>')
  })

  it('prints money in and an owner contribution as BUKTI KAS MASUK, and a drawing as BUKTI KAS KELUAR', () => {
    for (const kind of ['money_in', 'owner_contribution'] as const) {
      const out = transactionPrintHtml({ transaction: transaction({ kind, memo: '' }), profile, party }, fmt)
      for (const text of ['BUKTI KAS MASUK', 'Diterima dari', 'Diterima di', 'Total diterima']) expect(out, `${kind} ${text}`).toContain(text)
    }
    expect(transactionPrintHtml({ transaction: transaction({ kind: 'owner_contribution', memo: '' }), profile, party }, fmt)).toContain('Setoran modal')
    expect(transactionPrintHtml({ transaction: transaction({ kind: 'owner_drawing' }), profile, party }, fmt)).toContain('BUKTI KAS KELUAR')
  })

  it('prints a transfer from one account to the other, with no party', () => {
    const out = transactionPrintHtml({ transaction: transaction({ kind: 'transfer', account_name: '1-10002 Bank', counter_account_name: '1-10001 Kas', memo: 'Isi kas kecil' }), profile, party }, fmt)
    for (const text of ['BUKTI TRANSFER', 'Dari', '1-10002 Bank', 'Dipindahkan ke', '1-10001 Kas', 'Isi kas kecil', 'Jumlah dipindahkan']) expect(out, text).toContain(text)
    for (const text of ['Dibayarkan kepada', 'Toko', 'Jl. Pasar 2']) expect(out, text).not.toContain(text)
    expect(transactionPrintTitle({ number: 'KB-00001', contact_name: null }, 'PT Maju')).toBe('KB-00001 PT Maju')
  })
})
