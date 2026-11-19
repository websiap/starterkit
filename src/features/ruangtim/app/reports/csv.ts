// CSV files made in the browser (Laporan Kinerja's exports): quoted fields, a BOM so spreadsheets read UTF-8.

const field = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const toCsv = (rows: readonly (readonly unknown[])[]) => rows.map(row => row.map(field).join(',')).join('\r\n')

/** Offers `rows` as a CSV download named `name`. */
export function downloadCsv(name: string, rows: readonly (readonly unknown[])[]) {
  const url = URL.createObjectURL(new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
