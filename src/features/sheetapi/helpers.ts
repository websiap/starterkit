import type { Cell } from './google-auth'

export type DataRow = Record<string, Cell> & { __rowIndex: number }
export type SearchCondition = { op: 'eq' | 'not'; value: string }
  | { op: 'gt' | 'lt' | 'gte' | 'lte'; value: number }
  | { op: 'wildcard'; value: RegExp }

export function numberToLetter(num: number): string {
  let result = ''
  for (; num > 0; num = Math.floor((num - 1) / 26)) result = String.fromCharCode(65 + (num - 1) % 26) + result
  return result
}

export function detectValues(value: Cell | undefined): Cell {
  if (value === '' || value == null) return null
  if (value === 'TRUE') return true
  if (value === 'FALSE') return false
  return value
}

export function castNumber(value: Cell): Cell {
  return typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value
}

export function parseSearchValue(value: string, caseSensitive = false): SearchCondition {
  if (value.startsWith('>=')) return { op: 'gte', value: parseFloat(value.slice(2)) }
  if (value.startsWith('<=')) return { op: 'lte', value: parseFloat(value.slice(2)) }
  if (value.startsWith('>')) return { op: 'gt', value: parseFloat(value.slice(1)) }
  if (value.startsWith('<')) return { op: 'lt', value: parseFloat(value.slice(1)) }
  const text = caseSensitive ? value : value.toLowerCase()
  if (text.startsWith('!')) return { op: 'not', value: text.slice(1) }
  if (!text.includes('*')) return { op: 'eq', value: text }
  const pattern = text.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*')
  return { op: 'wildcard', value: new RegExp(`^${pattern}$`) }
}

export function matchCondition(rowValue: Cell | undefined, { op, value }: SearchCondition, caseSensitive = false): boolean {
  const text = String(rowValue ?? '')
  const normalized = caseSensitive ? text : text.toLowerCase()
  switch (op) {
    case 'eq': return normalized === value
    case 'not': return normalized !== value
    case 'wildcard': return value.test(normalized)
    case 'gt': return parseFloat(text) > value
    case 'lt': return parseFloat(text) < value
    case 'gte': return parseFloat(text) >= value
    case 'lte': return parseFloat(text) <= value
  }
}

/** For `/:column/:value`. An empty cell, or a column the row does not have, matches nothing: not even the words "null" and "undefined". */
export function cellMatches(cell: Cell | undefined, value: string): boolean {
  return cell != null && String(cell) === value
}

/** Sorts by the text of the cells. In a column cast to numbers: empty cells, then numbers by size, then other text. */
export function sortRows(rows: DataRow[], column: string, numeric: boolean, descending: boolean): void {
  const rank = (cell: Cell | undefined) => !numeric || cell == null ? 0 : typeof cell === 'number' ? 1 : 2
  const compare = <T extends string | number>(a: T, b: T) => a < b ? -1 : a > b ? 1 : 0
  const direction = descending ? -1 : 1
  rows.sort(({ [column]: a }, { [column]: b }) => direction * (compare(rank(a), rank(b))
    || (numeric && typeof a === 'number' && typeof b === 'number' ? compare(a, b) : compare(String(a ?? ''), String(b ?? '')))))
}

export function shuffleArray<T>(array: T[]): void {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]]
  }
}

export function rowsToObjects(header: string[], rows: Cell[][], castColumns: readonly string[] = []): DataRow[] {
  const numeric = castColumns.length ? header.map(column => castColumns.includes(column)) : null
  return rows.map((row, index) => {
    const record: DataRow = Object.create(null)
    for (let i = 0; i < header.length; i++) {
      const value = detectValues(row[i])
      record[header[i]] = numeric?.[i] ? castNumber(value) : value
    }
    record.__rowIndex = index + 2
    return record
  })
}

export function getCurrentDateTime(tzOffset = 0, now = Date.now()): string {
  return new Date(now + tzOffset * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
}

/** Append batches share their maxima; update matches each use the same original values as legacy. */
export function processSpecialValues(input: Record<string, Cell>[], existing: DataRow[], tzOffset: number, advance: boolean, now = Date.now()): Record<string, Cell>[] {
  const maxima = new Map<string, number>()
  const insertedMaxima = new Map<string, number>()
  let dateTime: string | undefined
  return input.map(row => Object.fromEntries(Object.entries(row).map(([column, value]) => {
    if (value === 'TIMESTAMP') return [column, Math.floor(now / 1000)]
    if (value === 'DATETIME') return [column, dateTime ??= getCurrentDateTime(tzOffset, now)]
    if (value === 'INCREMENT') {
      if (!maxima.has(column)) {
        let max: number | undefined
        for (const prior of existing) {
          const number = parseFloat(String(prior[column]))
          if (!Number.isNaN(number) && (max === undefined || number > max)) max = number
        }
        const inserted = insertedMaxima.get(column)
        if (inserted !== undefined && (max === undefined || inserted > max)) max = inserted
        maxima.set(column, max ?? 0)
      }
      value = maxima.get(column)! + 1
      if (advance) maxima.set(column, value)
    } else if (advance) {
      const number = parseFloat(String(value))
      if (!Number.isNaN(number) && number > (insertedMaxima.get(column) ?? -Infinity)) insertedMaxima.set(column, number)
      if (maxima.has(column) && number > maxima.get(column)!) maxima.set(column, number)
    }
    return [column, value]
  })))
}
