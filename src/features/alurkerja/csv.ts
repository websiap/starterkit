// Pure RFC 4180 CSV builder with UTF-8 BOM and spreadsheet formula neutralization.

function safeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return ''
  let text = String(raw)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers.map(safeCsvCell).join(',')]
  for (const row of rows) {
    lines.push(row.map(safeCsvCell).join(','))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
