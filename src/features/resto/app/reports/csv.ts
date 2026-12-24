/**
 * Rows as CSV text. Text that a spreadsheet would run as a formula (a customer name starting with "=", say) gets a
 * leading apostrophe; numbers stay numbers.
 */
export function csvText(rows: (string | number)[][]) {
  const escape = (cell: string | number) => {
    const s = typeof cell === 'string' && /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : String(cell)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return `\uFEFF${rows.map((r) => r.map(escape).join(',')).join('\r\n')}\r\n`
}
