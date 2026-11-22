import { describe, expect, it } from 'vitest'
import { excelText, xlsxBlob, xlsxLoader, type Cell, type XlsxColumn, type XlsxWriter } from './xlsx'

type Donation = { invoice: string; name: string; whatsapp: string; amount: bigint; currency: 'IDR' | 'MYR'; paidAt: Date }
const columns: XlsxColumn<Donation>[] = [
  { header: 'Invoice', value: row => ({ text: row.invoice }) },
  { header: 'Nama', value: row => ({ text: row.name }) },
  { header: 'WhatsApp', value: row => ({ text: row.whatsapp }) },
  { header: 'Nominal', value: row => ({ money: row.amount, currency: row.currency }) },
  { header: 'Mata uang', value: row => ({ text: row.currency }) },
  { header: 'Dibayar', value: row => ({ date: row.paidAt }) },
]

describe('excelText', () => {
  it('defuses what a spreadsheet would read as a formula', () => {
    for (const value of ['=HYPERLINK("http://x")', '+62 812', '-1+1', '@SUM(A1)', '\t=1', '\r=1']) expect(excelText(value)).toBe(`'${value}`)
    for (const value of ['Budi', '6281234567890', '', 'a=b']) expect(excelText(value)).toBe(value)
  })
})

describe('xlsxBlob', () => {
  // workerd cannot fetch remote modules, so the loader is replaced here and the test checks what xlsxBlob hands
  // the writer — the header row, the cell types (a phone number a string, money a number up to 2^53 units, larger
  // amounts exact as text), the column widths and the sticky header. The real writer's bytes were proven in
  // Chrome against esm.sh (phase 0 log); the formula defusal itself is covered by excelText above.
  it('hands the writer a bold header row and typed cells, with the sheet and widths', async () => {
    const rows: Donation[] = [
      { invoice: 'INV-1', name: '=cmd|"/c calc"!A0', whatsapp: '6281234567890', amount: 150_000n, currency: 'IDR', paidAt: new Date('2026-11-22T03:04:00Z') },
      { invoice: 'INV-2', name: 'Siti', whatsapp: '60123456789', amount: 1250n, currency: 'MYR', paidAt: new Date('2026-11-22T03:04:00Z') },
      { invoice: 'INV-3', name: 'Besar', whatsapp: '6281111111111', amount: 2n ** 53n + 1n, currency: 'IDR', paidAt: new Date('2026-11-22T03:04:00Z') },
    ]
    let received: { data?: Cell[][]; options?: { sheet: string; columns: { width: number }[]; stickyRowsCount: number } } = {}
    const writer: XlsxWriter = (data, options) => {
      received = { data, options }
      return { toBlob: () => new Blob(['stub']) }
    }
    xlsxLoader.current = async () => writer
    await xlsxBlob(rows, columns, 'Donasi')
    const data = received.data!
    expect(data).toHaveLength(4)
    expect(data[0]!.map(cell => (cell as { value: string }).value)).toEqual(columns.map(column => column.header))
    expect(data[0]!.every(cell => (cell as { fontWeight?: string }).fontWeight === 'bold')).toBe(true)
    expect(data[1]).toEqual([
      { value: 'INV-1', type: String },
      { value: "'=cmd|\"/c calc\"!A0", type: String }, // the formula defused before the writer sees it
      { value: '6281234567890', type: String }, // a phone number is a string, never 6,28E+12
      { value: 150000, type: Number, format: '#,##0' },
      { value: 'IDR', type: String },
      { value: new Date('2026-11-22T03:04:00Z'), type: Date, format: 'dd/mm/yyyy hh:mm' },
    ])
    expect(data[2]!.at(3)).toMatchObject({ value: 12.5, type: Number, format: '#,##0.00' })
    expect(data[3]!.at(3)).toMatchObject({ value: '9007199254740993', type: String }) // above 2^53: exact as text
    expect(received.options).toEqual({ sheet: 'Donasi', columns: columns.map(() => ({ width: 18 })), stickyRowsCount: 1 })
  })

  // The real writer's bytes are checked in a real browser (the loader fetches esm.sh there), not in workerd: for
  // a large archive fflate compresses in a Web Worker, which the Workers runtime does not have (ReferenceError:
  // Worker is not defined). The file is built in the browser only.
})
