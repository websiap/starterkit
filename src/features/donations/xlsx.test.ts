import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { excelText, xlsxBlob, type XlsxColumn } from './xlsx'

type Donation = { invoice: string; name: string; whatsapp: string; amount: bigint; currency: 'IDR' | 'MYR'; paidAt: Date }
const columns: XlsxColumn<Donation>[] = [
  { header: 'Invoice', value: row => ({ text: row.invoice }) },
  { header: 'Nama', value: row => ({ text: row.name }) },
  { header: 'WhatsApp', value: row => ({ text: row.whatsapp }) },
  { header: 'Nominal', value: row => ({ money: row.amount, currency: row.currency }) },
  { header: 'Mata uang', value: row => ({ text: row.currency }) },
  { header: 'Dibayar', value: row => ({ date: row.paidAt }) },
]

/** The workbook's files, as text. */
async function open(blob: Blob) {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  return Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]))
}
const sheetText = (files: Record<string, string>) => files['xl/worksheets/sheet1.xml'] + (files['xl/sharedStrings.xml'] ?? '')

describe('excelText', () => {
  it('defuses what a spreadsheet would read as a formula', () => {
    for (const value of ['=HYPERLINK("http://x")', '+62 812', '-1+1', '@SUM(A1)', '\t=1', '\r=1']) expect(excelText(value)).toBe(`'${value}`)
    for (const value of ['Budi', '6281234567890', '', 'a=b']) expect(excelText(value)).toBe(value)
  })
})

describe('xlsxBlob', () => {
  it('writes text, exact money as numbers or text, and dates', async () => {
    const rows: Donation[] = [
      { invoice: 'INV-1', name: '=cmd|"/c calc"!A0', whatsapp: '6281234567890', amount: 150_000n, currency: 'IDR', paidAt: new Date('2026-11-22T03:04:00Z') },
      { invoice: 'INV-2', name: 'Siti', whatsapp: '60123456789', amount: 1250n, currency: 'MYR', paidAt: new Date('2026-11-22T03:04:00Z') },
      { invoice: 'INV-3', name: 'Besar', whatsapp: '6281111111111', amount: 2n ** 53n + 1n, currency: 'IDR', paidAt: new Date('2026-11-22T03:04:00Z') },
    ]
    const files = await open(await xlsxBlob(rows, columns))
    const text = sheetText(files)
    expect(text).toContain('Nominal')
    // The phone number is a string cell, never a number Excel would show as 6,28E+12.
    expect(text).toContain('6281234567890')
    expect(files['xl/worksheets/sheet1.xml']).not.toMatch(/<v>6281234567890<\/v>/)
    expect(text).toContain("'=cmd|")
    expect(files['xl/worksheets/sheet1.xml']).toContain('<v>150000</v>')
    expect(files['xl/worksheets/sheet1.xml']).toContain('<v>12.5</v>')
    expect(text).toContain('9007199254740993') // above 2^53: kept exact as text
    expect(files['xl/styles.xml']).toContain('#,##0.00')
  })

  // 50 000 rows are checked in a real browser, not here: for a large archive fflate compresses in a Web Worker, which
  // the Workers runtime does not have (ReferenceError: Worker is not defined). The file is built in the browser only.
})
