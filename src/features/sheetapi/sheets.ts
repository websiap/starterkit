import { GoogleApiError, type Cell, type GoogleClient, type SheetProperties, type ValueUpdate } from './google-auth'
import { numberToLetter, processSpecialValues, rowsToObjects, type DataRow } from './helpers'

export function sheetRange(sheet: string, range: string): string {
  return `'${sheet.replaceAll("'", "''")}'!${range}`
}

export function resolveSheetName(google: GoogleClient, id: string, sheet?: string | null): Promise<string> | string {
  return sheet || google.getFirstSheetName(id)
}

export async function getAllData(google: GoogleClient, id: string, sheet: string) {
  const { valueRanges } = await google.batchGetValues(id, [sheetRange(sheet, 'A1:ZZ1'), sheetRange(sheet, 'A2:ZZ')])
  return { headerRow: valueRanges[0]?.values?.[0]?.map(value => String(value ?? '')) ?? [], rows: valueRanges[1]?.values ?? [] }
}

function addHeaders(sheet: string, columnList: string[], rows: Record<string, Cell>[]): ValueUpdate[] {
  const newHeaders: ValueUpdate[] = []
  for (const row of rows) for (const column of Object.keys(row)) {
    if (columnList.includes(column)) continue
    columnList.push(column)
    newHeaders.push({ range: sheetRange(sheet, `${numberToLetter(columnList.length)}1`), values: [[column]] })
  }
  return newHeaders
}

export async function appendRows(google: GoogleClient, id: string, sheet: string, input: Record<string, Cell>[], tzOffset: number) {
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const entries = processSpecialValues(input, rowsToObjects(headerRow, rows), tzOffset, true)
  const headers = addHeaders(sheet, headerRow, input)
  if (headers.length) await google.batchUpdateValues(id, headers)
  const values = entries.map(row => headerRow.map(column => row[column] ?? ''))
  const result = await google.appendValues(id, sheetRange(sheet, `A:${numberToLetter(headerRow.length)}`), values)
  return { created: result.updates?.updatedRows || input.length }
}

export async function updateRows(google: GoogleClient, id: string, sheet: string, column: string, value: string, input: Record<string, Cell>, tzOffset: number) {
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const data = rowsToObjects(headerRow, rows)
  const matches = data.filter(row => String(row[column]) === value)
  if (!matches.length) return { updated: 0 }
  const updates = addHeaders(sheet, headerRow, [input])
  const [entry] = processSpecialValues([input], data, tzOffset, false)
  for (const [name, val] of Object.entries(entry)) {
    const letter = numberToLetter(headerRow.indexOf(name) + 1)
    for (const row of matches) updates.push({ range: sheetRange(sheet, `${letter}${row.__rowIndex}`), values: [[val]] })
  }
  await google.batchUpdateValues(id, updates)
  return { updated: matches.length }
}

export async function findSheet(google: GoogleClient, id: string, name: string): Promise<SheetProperties> {
  const spreadsheet = await google.getSpreadsheet(id)
  const sheet = spreadsheet.sheets.find(({ properties }) => properties.title === name)
  if (!sheet) throw new GoogleApiError(404, 'Sheet not found')
  return sheet.properties
}

function deleteDimension(sheetId: number, startIndex: number, endIndex: number) {
  return { deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex, endIndex } } }
}

export async function deleteRows(google: GoogleClient, id: string, sheet: string, column: string, value: string) {
  const { sheetId } = await findSheet(google, id, sheet)
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const data = rowsToObjects(headerRow, rows)
  const requests = []
  for (let i = data.length - 1; i >= 0; i--) {
    if (String(data[i][column]) === value) requests.push(deleteDimension(sheetId, i + 1, i + 2))
  }
  if (requests.length) await google.batchUpdate(id, requests)
  return { deleted: requests.length }
}

export async function deleteAllRows(google: GoogleClient, id: string, sheet: string, withFirstRow: boolean) {
  const { sheetId, gridProperties: { rowCount } } = await findSheet(google, id, sheet)
  if (withFirstRow) {
    // Sheets requires at least one row. Insert a blank keeper before deleting the original grid rows, atomically.
    await google.batchUpdate(id, [{ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, inheritFromBefore: false } }, deleteDimension(sheetId, 1, rowCount + 1)])
    return { deleted: rowCount }
  }
  if (rowCount > 1) await google.batchUpdate(id, [deleteDimension(sheetId, 1, rowCount)])
  return { deleted: Math.max(0, rowCount - 1) }
}

export function payloadRows(value: unknown): Record<string, Cell>[] | null {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'data' in value && value.data) value = value.data
  const rows = Array.isArray(value) ? value : [value]
  if (!rows.length || !rows.every(row => row && typeof row === 'object' && !Array.isArray(row)
    && Object.values(row).every(cell => cell === null || typeof cell === 'string' || typeof cell === 'boolean' || (typeof cell === 'number' && Number.isFinite(cell))))) return null
  return rows as Record<string, Cell>[]
}

export function pageRows(data: DataRow[], query: URLSearchParams): Omit<DataRow, '__rowIndex'>[] {
  const offset = Math.max(0, parseInt(query.get('offset') ?? '', 10) || 0)
  const limit = parseInt(query.get('limit') ?? '', 10)
  const end = limit < 0 ? Math.max(offset, data.length + limit) : limit ? offset + limit : data.length
  return data.slice(offset, end).map(({ __rowIndex, ...row }) => row)
}
