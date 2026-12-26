import { describe, expect, it } from 'vitest'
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

/** The parts of a ZIP file by name, read from its central directory. */
async function unzip(blob: Blob): Promise<Map<string, string>> {
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer), text = new TextDecoder()
  let end = bytes.length - 22
  while (view.getUint32(end, true) !== 0x06054b50) end--
  const parts = new Map<string, string>()
  for (let at = view.getUint32(end + 16, true), left = view.getUint16(end + 10, true); left > 0; left--) {
    const size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = new Blob([bytes.slice(start, start + size)])
    const stored = view.getUint16(at + 10, true) === 0
    parts.set(text.decode(bytes.slice(at + 46, at + 46 + nameLength)),
      await new Response(stored ? data : data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text())
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return parts
}
const unescape = (xml: string) => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&')

describe('excelText', () => {
  it('defuses what a spreadsheet would read as a formula', () => {
    for (const value of ['=HYPERLINK("http://x")', '+62 812', '-1+1', '@SUM(A1)', '\t=1', '\r=1']) expect(excelText(value)).toBe(`'${value}`)
    for (const value of ['Budi', '6281234567890', '', 'a=b']) expect(excelText(value)).toBe(value)
  })
})

describe('xlsxBlob', () => {
  // The real writer. A file with thousands of rows is compressed in a Web Worker, which workerd does not have; one this
  // small is not.
  it('writes a bold, sticky header and typed cells, and no formula', async () => {
    const paidAt = new Date('2026-11-22T03:04:00Z')
    const parts = await unzip(await xlsxBlob([
      { invoice: 'INV-1', name: '=cmd|"/c calc"!A0', whatsapp: '6281234567890', amount: 150_000n, currency: 'IDR', paidAt },
      { invoice: 'INV-2', name: 'Siti', whatsapp: '60123456789', amount: 1250n, currency: 'MYR', paidAt },
      { invoice: 'INV-3', name: 'Besar', whatsapp: '6281111111111', amount: 2n ** 53n + 1n, currency: 'IDR', paidAt },
    ], columns, 'Donasi'))
    const sheet = parts.get('xl/worksheets/sheet1.xml')!
    const strings = [...(parts.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>.*?<t[^>]*>(.*?)<\/t>.*?<\/si>/gs)].map(match => unescape(match[1]!))
    const rows = [...sheet.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(row => [...row[1]!.matchAll(/<c ([^>]*)>.*?<v>(.*?)<\/v>.*?<\/c>/gs)]
      .map(cell => cell[1]!.includes('t="s"') ? strings[Number(cell[2])] : Number(cell[2])))
    const day = expect.closeTo(46348.1277, 3) // the serial number of 2026-11-22 03:04
    expect(rows).toEqual([
      columns.map(column => column.header),
      ['INV-1', "'=cmd|\"/c calc\"!A0", '6281234567890', 150000, 'IDR', day], // a phone number is text, never 6,28E+12
      ['INV-2', 'Siti', '60123456789', 12.5, 'MYR', day],
      ['INV-3', 'Besar', '6281111111111', '9007199254740993', 'IDR', day], // above 2^53: exact as text
    ])
    expect(sheet).not.toContain('<f>')
    expect(sheet).toContain('state="frozen"')
    expect(parts.get('xl/workbook.xml')).toContain('name="Donasi"')
    const styles = parts.get('xl/styles.xml')!
    for (const wanted of ['<b/>', '#,##0.00', 'dd/mm/yyyy hh:mm']) expect(styles).toContain(wanted)
  })
})
