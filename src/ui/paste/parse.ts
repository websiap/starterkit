// Cells copied from Excel or Google Sheets arrive as text: tab between cells, a line break between rows, and a cell
// wrapped in double quotes (inner quotes doubled) when it holds a tab, a line break, or a quote. Pure, no DOM.

/**
 * The rows of a paste. Tab-separated; when the text has no tab and every non-empty line has a semicolon, it is read
 * as semicolon CSV (what Indonesian Excel saves), never as comma CSV, because a comma is the decimal separator here.
 * Unquoted cells are trimmed; empty cells stay (as ''), trailing empty rows go.
 */
export function parsePaste(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim())
  const delimiter = !text.includes('\t') && lines.length > 0 && lines.every((line) => line.includes(';')) ? ';' : '\t'
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let inQuotes = false
  let i = 0

  const endCell = () => {
    row.push(quoted ? cell : cell.trim())
    cell = ''
    quoted = false
  }
  const endRow = () => {
    endCell()
    rows.push(row)
    row = []
  }

  while (i < text.length) {
    const char = text[i]!
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 2; continue }
      if (char === '"') { inQuotes = false; i++; continue }
      cell += char
      i++
      continue
    }
    if (char === '"' && cell.trim() === '' && !quoted) { cell = ''; quoted = true; inQuotes = true; i++; continue }
    if (char === delimiter) { endCell(); i++; continue }
    if (char === '\r' && text[i + 1] === '\n') { endRow(); i += 2; continue }
    if (char === '\n') { endRow(); i++; continue }
    cell += char
    i++
  }
  if (cell !== '' || quoted || row.length) endRow()

  while (rows.length && rows[rows.length - 1]!.every((value) => value === '')) rows.pop()
  return rows
}

/** Rows as tab-separated text for the clipboard, quoting cells the way spreadsheets do, so they paste back as cells. */
export function toTsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((row) => row.map((value) => {
    const text = value === null || value === undefined ? '' : String(value)
    return /[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }).join('\t')).join('\r\n')
}
