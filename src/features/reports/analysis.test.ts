import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '../contacts/contract'
import type { Item, TaxRate } from '../items/contract'
import type { Account } from '../ledger/contract'
import type { ContactAnalysis, ItemAnalysis, ProfitLoss, TaxSummary } from './contract'

let cookie: string
let accounts: Account[]
let taxes: TaxRate[]
let maju: Contact
let sentosa: Contact
let supplier: Contact
let consulting: Item
let material: Item

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T>() }
}
const get = async <T>(path: string) => {
  const { status, body } = await send<T>(path)
  expect(status, path).toBe(200)
  return body
}
const account = (code: string) => accounts.find((a) => a.code === code)!
const tax = (code: string) => taxes.find((t) => t.code === code)!
const ok = async (path: string, body: unknown) => { const result = await send(path, 'POST', body); expect(result.status, JSON.stringify(result.body)).toBe(201); return result.body }

const FEB = 'from=2026-02-01&to=2026-02-28'
const byCustomer = (query = FEB) => get<ContactAnalysis>(`/api/reports/sales-by-customer?${query}`)
const byVendor = (query = FEB) => get<ContactAnalysis>(`/api/reports/purchases-by-vendor?${query}`)
const salesItems = (query = FEB) => get<ItemAnalysis>(`/api/reports/sales-by-item?${query}`)
const purchaseItems = (query = FEB) => get<ItemAnalysis>(`/api/reports/purchases-by-item?${query}`)
const taxSummary = (query = FEB) => get<TaxSummary>(`/api/reports/tax-summary?${query}`)

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await get<{ items: Account[] }>('/api/ledger/accounts')).items
  taxes = (await get<{ items: TaxRate[] }>('/api/tax-rates')).items
  const contact = async (kind: string, displayName: string) => ((await ok('/api/contacts', { kind, displayName })) as { contact: Contact }).contact
  maju = await contact('customer', 'PT Maju Jaya')
  sentosa = await contact('customer', 'CV Sentosa')
  supplier = await contact('vendor', 'PT Pemasok Utama')
  consulting = ((await ok('/api/items', { kind: 'service', name: 'Jasa Konsultasi', sellable: true, purchasable: false, sellPrice: 100_000, sellAccountId: account('4-10000').id })) as { item: Item }).item
  material = ((await ok('/api/items', { kind: 'non_inventory', name: 'Bahan Habis Pakai', sellable: false, purchasable: true, costPrice: 20_000, costAccountId: account('6-10500').id })) as { item: Item }).item

  const sell = (over: Record<string, unknown> = {}) => ({ accountId: account('4-10000').id, description: 'Jasa', quantity: 1000, unitPrice: 100_000, ...over })
  const buy = (over: Record<string, unknown> = {}) => ({ accountId: account('6-10500').id, description: 'Bahan', quantity: 1000, unitPrice: 20_000, ...over })
  const ppn = tax('PPN11').id
  // February: two invoices (one with a document discount), a cash sale, a credit note; one more invoice in March; a draft.
  await ok('/api/invoices', { contactId: maju.id, date: '2026-02-10', status: 'posted', lines: [sell({ itemId: consulting.id, quantity: 2000, taxRateId: ppn }), sell({ unitPrice: 50_000 })] })
  await ok('/api/invoices', { contactId: sentosa.id, date: '2026-02-12', status: 'posted', discountKind: 'amount', discountValue: 25_000, lines: [sell({ itemId: consulting.id, taxRateId: ppn }), sell({ unitPrice: 50_000, taxRateId: ppn })] })
  await ok('/api/receipts', { date: '2026-02-15', depositAccountId: account('1-10001').id, lines: [sell({ itemId: consulting.id, quantity: 500 })] })
  await ok('/api/credit-notes', { contactId: maju.id, date: '2026-02-20', lines: [sell({ itemId: consulting.id, taxRateId: ppn })] })
  await ok('/api/invoices', { contactId: maju.id, date: '2026-03-05', status: 'posted', lines: [sell({ itemId: consulting.id, unitPrice: 10_000 })] })
  await ok('/api/invoices', { contactId: sentosa.id, date: '2026-02-18', status: 'draft', lines: [sell({ unitPrice: 999_999 })] })
  // Purchases: a bill, an expense with no vendor, a vendor credit.
  await ok('/api/bills', { contactId: supplier.id, date: '2026-02-08', status: 'posted', lines: [buy({ itemId: material.id, quantity: 3000, taxRateId: ppn })] })
  await ok('/api/expenses', { date: '2026-02-18', paymentAccountId: account('1-10001').id, lines: [{ accountId: account('6-10500').id, description: 'Alat tulis', amount: 40_000, taxRateId: ppn }] })
  await ok('/api/vendor-credits', { contactId: supplier.id, date: '2026-02-22', lines: [buy({ itemId: material.id, taxRateId: ppn })] })
})

describe('sales per customer', () => {
  it('adds invoices and receipts and subtracts credit notes, before PPN and after the document discount', async () => {
    const report = await byCustomer()
    expect(report.side).toBe('sales')
    expect(report.rows).toEqual([
      { contactId: maju.id, name: 'PT Maju Jaya', documents: 1, amount: 150_000 },
      { contactId: sentosa.id, name: 'CV Sentosa', documents: 1, amount: 125_000 },
      { contactId: null, name: 'Tanpa pelanggan', documents: 1, amount: 50_000 },
    ])
    expect(report.total).toBe(325_000)
  })

  it('counts only documents dated in the period, and no drafts', async () => {
    const march = await byCustomer('from=2026-03-01&to=2026-03-31')
    expect(march.rows).toEqual([{ contactId: maju.id, name: 'PT Maju Jaya', documents: 1, amount: 10_000 }])
    expect((await byCustomer('from=2026-02-18&to=2026-02-18')).rows).toEqual([])
  })

  it('equals the income accounts of the profit and loss for the same period (AC-F6-05)', async () => {
    const profit = await get<ProfitLoss>(`/api/reports/profit-loss?${FEB}`)
    expect((await byCustomer()).total).toBe(profit.income.totals[0])
    expect((await salesItems()).total).toBe(profit.income.totals[0])
  })
})

describe('prices that include tax', () => {
  it('still equal the ledger with a discount in percent and an adjustment (AC-F6-05)', async () => {
    const line = (over: Record<string, unknown>) => ({ accountId: account('4-10000').id, description: 'Jasa', quantity: 1000, unitPrice: 111_000, taxRateId: tax('PPN11').id, ...over })
    await ok('/api/invoices', { contactId: maju.id, date: '2026-02-25', status: 'posted', pricesIncludeTax: true, discountKind: 'percent', discountValue: 500, adjustment: 3,
      lines: [line({ itemId: consulting.id }), line({ unitPrice: 55_500, quantity: 3000 })] })
    const profit = await get<ProfitLoss>(`/api/reports/profit-loss?${FEB}`)
    expect((await byCustomer()).total).toBe(profit.income.totals[0])
    expect((await salesItems()).total).toBe(profit.income.totals[0])
    const summary = await taxSummary()
    expect([summary.differenceOutput, summary.differenceInput]).toEqual([0, 0])
  })
})

describe('sales per item', () => {
  it('gives quantity, amount, and average price, with lines without an item together', async () => {
    const report = await salesItems()
    // Jasa Konsultasi: 2 + 1 + 0.5 − 1 units; 200,000 + 83,333 + 50,000 − 100,000 (the discount took 16,667 of the second invoice).
    expect(report.rows).toEqual([
      { itemId: consulting.id, code: null, name: 'Jasa Konsultasi', unit: null, quantity: 2_500, amount: 233_333, average: 93_333 },
      { itemId: null, code: null, name: 'Tanpa barang', unit: null, quantity: 2_000, amount: 91_667, average: 45_834 },
    ])
    expect(report.total).toBe(325_000)
  })
})

describe('purchases', () => {
  it('per vendor: bills and expenses less vendor credits', async () => {
    const report = await byVendor()
    expect(report.side).toBe('purchases')
    expect(report.rows).toEqual([
      { contactId: supplier.id, name: 'PT Pemasok Utama', documents: 1, amount: 40_000 },
      { contactId: null, name: 'Tanpa pemasok', documents: 1, amount: 40_000 },
    ])
    expect(report.total).toBe(80_000)
  })

  it('per item, and equal to the expense accounts of the profit and loss (AC-F6-05)', async () => {
    const report = await purchaseItems()
    expect(report.rows).toEqual([
      { itemId: material.id, code: null, name: 'Bahan Habis Pakai', unit: null, quantity: 2_000, amount: 40_000, average: 20_000 },
      { itemId: null, code: null, name: 'Tanpa barang', unit: null, quantity: 1_000, amount: 40_000, average: 40_000 },
    ])
    const profit = await get<ProfitLoss>(`/api/reports/profit-loss?${FEB}`)
    expect(report.total).toBe(profit.expense.totals[0]! + profit.costOfSales.totals[0]!)
    expect((await byVendor()).total).toBe(report.total)
  })
})

describe('tax summary', () => {
  it('has DPP and PPN per rate for output and input, and the net owed', async () => {
    const report = await taxSummary()
    // Output: 200,000 + 125,000 (after the 25,000 discount) − 100,000 credited; input: 60,000 + 40,000 − 20,000.
    expect(report.rows).toEqual([{ rate: 1100, name: 'PPN 11%', outputBase: 225_000, outputTax: 24_750, inputBase: 80_000, inputTax: 8_800, net: 15_950 }])
    expect(report.totals).toEqual({ outputBase: 225_000, outputTax: 24_750, inputBase: 80_000, inputTax: 8_800, net: 15_950 })
  })

  it('lists the documents behind each rate, credits negative', async () => {
    const report = await taxSummary()
    expect(report.documents.map((doc) => [doc.direction, doc.source_type, doc.date, doc.base, doc.tax, doc.party])).toEqual([
      ['input', 'bill', '2026-02-08', 60_000, 6_600, 'PT Pemasok Utama'],
      ['output', 'invoice', '2026-02-10', 200_000, 22_000, 'PT Maju Jaya'],
      ['output', 'invoice', '2026-02-12', 125_000, 13_750, 'CV Sentosa'],
      ['input', 'expense', '2026-02-18', 40_000, 4_400, ''],
      ['output', 'credit_note', '2026-02-20', -100_000, -11_000, 'PT Maju Jaya'],
      ['input', 'vendor_credit', '2026-02-22', -20_000, -2_200, 'PT Pemasok Utama'],
    ])
    expect(report.documents.every((doc) => doc.number)).toBe(true)
  })

  it('agrees with the PPN accounts of the ledger, and leaves deposits to the tax office out (AC-F6-05)', async () => {
    const before = await taxSummary()
    expect([before.ledgerOutput, before.ledgerInput]).toEqual([24_750, 8_800])
    expect([before.differenceOutput, before.differenceInput]).toEqual([0, 0])
    // A deposit to the tax office debits PPN Keluaran: the check still agrees because it only reads the documents.
    const output = account('2-10200')
    const bank = account('1-10002')
    await ok('/api/ledger/journals', { date: '2026-02-25', status: 'posted', lines: [{ accountId: output.id, debit: 15_950, credit: 0 }, { accountId: bank.id, debit: 0, credit: 15_950 }] })
    const after = await taxSummary()
    expect([after.differenceOutput, after.differenceInput]).toEqual([0, 0])
    expect(after.totals).toEqual(before.totals)
  })

  it('is empty for a period with no PPN', async () => {
    const report = await taxSummary('from=2026-04-01&to=2026-04-30')
    expect(report.rows).toEqual([])
    expect(report.totals.net).toBe(0)
  })
})

describe('requests', () => {
  it('refuse a bad period and wait for a session', async () => {
    for (const name of ['sales-by-customer', 'sales-by-item', 'purchases-by-vendor', 'purchases-by-item', 'tax-summary']) {
      expect((await call(`/api/reports/${name}?from=2026-03-01&to=2026-02-01`, { cookie })).status, name).toBe(400)
      expect((await call(`/api/reports/${name}?${FEB}`)).status, name).toBe(401)
    }
  })
})
