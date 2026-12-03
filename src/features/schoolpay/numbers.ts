// Transaction number formats (SPEC 6.6). Pure: the settings declaration validates with it, the server renders with it.

const TOKEN = /\{(YYYY|YY|MM|N{3,8})\}/g
const LITERAL = /^[A-Za-z0-9/.\-]*$/

/** Why a format cannot be used, or null when it can. */
export function formatProblem(format: string): string | null {
  if (format.length < 4 || format.length > 40) return 'Format harus 4 sampai 40 karakter.'
  const tokens = [...format.matchAll(TOKEN)].map(match => match[1]!)
  if (tokens.filter(token => token.startsWith('N')).length !== 1) return 'Format harus memuat tepat satu nomor urut, misalnya {NNNNNN}.'
  if (!LITERAL.test(format.replace(TOKEN, ''))) return 'Selain kode dalam kurung kurawal, hanya huruf, angka, /, -, dan . yang boleh.'
  return null
}

/** When the sequence restarts: `YYYY-MM` with a month token, `YYYY` with only a year, `''` never. */
export function periodOf(format: string, date: string): string {
  if (format.includes('{MM}')) return date.slice(0, 7)
  if (format.includes('{YYYY}') || format.includes('{YY}')) return date.slice(0, 4)
  return ''
}

/** The number for sequence `sequence` on `date` (`YYYY-MM-DD`). */
export function renderNumber(format: string, date: string, sequence: number): string {
  return format.replace(TOKEN, (_, token: string) => {
    if (token === 'YYYY') return date.slice(0, 4)
    if (token === 'YY') return date.slice(2, 4)
    if (token === 'MM') return date.slice(5, 7)
    return String(sequence).padStart(token.length, '0')
  })
}
