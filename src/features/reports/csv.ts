// Pure helpers, shared by the export route and its tests.

/**
 * One CSV field. Text a person typed (names, notes) could start with `=`, `+`, `-`, `@`, a tab, or a carriage return, which
 * spreadsheets read as a formula; a leading apostrophe makes them plain text. Then RFC 4180 quoting for commas, quotes, and
 * line breaks.
 */
export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export const toCsv = (rows: (string | number | null)[][]) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
