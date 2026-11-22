// XLSX exports, written in the browser (docs/donations/DESIGN.md §8). The page reads the rows it may see from the API,
// page by page, and builds the file here. The writer loads from esm.sh at run time, its version pinned in the URL
// (user decision 2026-11-22): a browser-only dependency stays out of the bundle, out of bun.lock and out of the Worker.
import { CURRENCIES, formatAmount, type Currency } from './money'

/** One cell. Money keeps its currency; text that a spreadsheet could read as a formula is defused. */
export type XlsxValue =
  | { text: string }
  | { money: bigint; currency: Currency }
  | { count: number }
  | { date: Date }
  | null

export type XlsxColumn<Row> = { header: string; width?: number; value: (row: Row) => XlsxValue }

/**
 * Text as a spreadsheet should store it. A leading `=`, `+`, `-`, `@`, tab or carriage return gets a `'` in front, so
 * the cell stays text even after someone saves the sheet as CSV and opens it again (formula injection).
 */
export const excelText = (value: string) => /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

export type Cell = { value?: string | number | Date; type?: StringConstructor | NumberConstructor | DateConstructor; format?: string; fontWeight?: 'bold' } | null

function cell(value: XlsxValue): Cell {
  if (value === null) return null
  if ('text' in value) return { value: excelText(value.text), type: String }
  if ('count' in value) return { value: value.count, type: Number, format: '#,##0' }
  if ('date' in value) return { value: value.date, type: Date, format: 'dd/mm/yyyy hh:mm' }
  const { exponent } = CURRENCIES[value.currency]
  // A spreadsheet number is a double: exact for every amount up to 2^53 stored units. A larger one stays exact as text.
  const safe = value.money <= BigInt(Number.MAX_SAFE_INTEGER) && value.money >= -BigInt(Number.MAX_SAFE_INTEGER)
  if (!safe) return { value: formatAmount(value.money, value.currency), type: String }
  return { value: Number(value.money) / 10 ** exponent, type: Number, format: exponent ? '#,##0.00' : '#,##0' }
}

/** The writer, from esm.sh with the version pinned in the URL (user decision 2026-11-22). The specifier is a
 *  variable, so neither TypeScript nor Vite tries to resolve it at build time. */
const XLSX_WRITER = 'https://esm.sh/' + 'write-excel-file@4.1.1/browser'

export type XlsxWriter = (data: Cell[][], options: {
  sheet: string
  columns: { width: number }[]
  stickyRowsCount: number
}) => { toBlob(): Blob }

/** The writer, from esm.sh with the version pinned in the URL (user decision 2026-11-22). The specifier is a
 *  variable, so neither TypeScript nor Vite resolves it at build time. workerd cannot fetch remote modules, so
 *  tests replace this loader (the real writer's bytes were proven in Chrome, see the phase 0 log). */
/** Tests replace `current` (workerd cannot fetch remote modules); the browser path is the default. */
export const xlsxLoader = {
  // `import()` of a remote ES module answers a namespace object, so the writer is its `default` (esm.sh's entry).
  current: (): Promise<XlsxWriter> => import(/* @vite-ignore */ XLSX_WRITER).then(module => ((module as { default?: XlsxWriter }).default ?? module) as XlsxWriter),
}

/** The workbook as a Blob: a header row, then one row per item. */
export async function xlsxBlob<Row>(rows: readonly Row[], columns: readonly XlsxColumn<Row>[], sheet = 'Data'): Promise<Blob> {
  const writeXlsxFile = await xlsxLoader.current()
  const data = [
    columns.map((column): Cell => ({ value: column.header, type: String, fontWeight: 'bold' })),
    ...rows.map(row => columns.map(column => cell(column.value(row)))),
  ]
  return writeXlsxFile(data, { sheet, columns: columns.map(column => ({ width: column.width ?? 18 })), stickyRowsCount: 1 }).toBlob()
}
