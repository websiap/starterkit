// CSV as password managers and browsers write it (RFC 4180), and as spreadsheets save it again: comma, semicolon, or
// tab, any line ending, quoted values with line breaks. Strict on purpose: a row that does not fit its header is reported,
// because guessing could put a password in the wrong field.

export type CsvRow = { line: number; values: string[]; problem: string | null }

/** Splits CSV text into rows; `line` is where a row starts, counted from 1. Empty lines are left out. */
export function parseCsv(input: string, delimiter = separatorOf(input)): CsvRow[] {
  const text = input.replace(/^\uFEFF/, '')
  const rows: CsvRow[] = []
  let at = 0
  let line = 1
  while (at < text.length) {
    const row: CsvRow = { line, values: [], problem: null }
    for (;;) {
      let value = ''
      if (text[at] === '"') {
        // Quoted: up to the next single quote; a doubled one is a quote in the value.
        at++
        for (;;) {
          const end = text.indexOf('"', at)
          if (end < 0) { value += text.slice(at); at = text.length; row.problem = 'Tanda kutip tidak ditutup.'; break }
          value += text.slice(at, end)
          at = end + 1
          if (text[at] !== '"') break
          value += '"'
          at++
        }
        line += breaks(value)
        if (at < text.length && text[at] !== delimiter && text[at] !== '\n' && text[at] !== '\r') {
          row.problem = 'Tanda kutip di tengah isian.'
          while (at < text.length && text[at] !== delimiter && text[at] !== '\n' && text[at] !== '\r') value += text[at++]
        }
      } else {
        const start = at
        while (at < text.length && text[at] !== delimiter && text[at] !== '\n' && text[at] !== '\r') at++
        value = text.slice(start, at)
      }
      row.values.push(value)
      if (text[at] !== delimiter) break
      at++
    }
    if (text[at] === '\r') at++
    if (text[at] === '\n' ) at++
    line++
    if (row.values.length > 1 || row.values[0] !== '' || row.problem) rows.push(row)
  }
  return rows
}

const breaks = (value: string) => value.match(/\r\n|\r|\n/g)?.length ?? 0

/** The separator of the first line, outside quotes: the most frequent of comma, semicolon, and tab. */
function separatorOf(input: string): string {
  const header = input.replace(/^\uFEFF/, '').replace(/"[^"]*"/g, '').split(/\r|\n/, 1)[0]!
  const count = (separator: string) => header.split(separator).length
  return [',', ';', '\t'].reduce((best, next) => count(next) > count(best) ? next : best)
}

const cell = (value: string) => /[",;\t\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
export const csvLine = (values: string[]) => values.map(cell).join(',')
