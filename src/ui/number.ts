// Numbers in the notation of the project's locale (1.234.567,89 in Indonesian, 1,234,567.89 in Malay), held as integers scaled by 10^decimals: money in minor units,
// quantities in thousandths, percentages in hundredths. No floats anywhere: formatting and parsing work on digit
// strings, so every safe integer round-trips exactly. The code and the comments below use the Indonesian notation; `notation`
// swaps the marks on the way in and out. Pure; used by NumberInput and by server code alike.
import { LOCALE, t, type Locale } from '@/locale'

/** Indonesian notation to that of `locale`, and back: in Malay the dot and the comma trade places. */
const notation = (text: string, locale: Locale) => locale === 'ms-MY' ? text.replace(/[.,]/g, mark => mark === '.' ? ',' : '.') : text

/** The mark before the decimals. */
export const DECIMAL = notation(',', LOCALE)

export type FormatOptions = {
  /** Digits after the comma: the value 12345 with 2 decimals is 123,45. */
  decimals?: number
  /** Dots between thousands (default true). */
  grouping?: boolean
  /** Drop trailing zero decimals (1,500 → 1,5; 150,000 → 150). For quantities. */
  trimZeros?: boolean
  /** How a negative value is written: -1.234 (default) or (1.234), as in financial statements. */
  negative?: 'minus' | 'parentheses'
  /** Default: the project's. */
  locale?: Locale
}

export function formatNumber(value: number, { decimals = 0, grouping = true, trimZeros = false, negative = 'minus', locale = LOCALE }: FormatOptions = {}): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`formatNumber: ${value} is not a safe integer`)
  const digits = Math.abs(value).toString().padStart(decimals + 1, '0')
  let whole = digits.slice(0, digits.length - decimals)
  let fraction = decimals ? digits.slice(-decimals) : ''
  if (trimZeros) fraction = fraction.replace(/0+$/, '')
  if (grouping) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const text = notation(fraction ? `${whole},${fraction}` : whole, locale)
  if (value >= 0) return text
  return negative === 'parentheses' ? `(${text})` : `-${text}`
}

export type ParseResult = { ok: true; value: number | null } | { ok: false; error: string }

const SIGNS = /rp|us\$|s\$|rm|€|£|¥|\$|%|\s/gi

/**
 * Reads what a person types: `1234567`, `1.234.567`, `1.234,5`, `-12`, `(12)`, `Rp 1.000`. A dot only separates
 * thousands, a comma only starts the decimals. Text that could mean two things (`1.5`, `1,234.5`) is an error
 * rather than a guess, and so are more decimals than `decimals` allows. Empty text is `null`.
 */
export function parseNumber(text: string, { decimals = 0, locale = LOCALE }: { decimals?: number; locale?: Locale } = {}): ParseResult {
  let rest = notation(text, locale).replace(SIGNS, '')
  if (!rest) return { ok: true, value: null }
  let sign = 1n
  if (/^\(.*\)$/.test(rest)) { sign = -1n; rest = rest.slice(1, -1) }
  else if (rest.startsWith('-')) { sign = -1n; rest = rest.slice(1) }
  if (!/^[\d.,]+$/.test(rest) || !/\d/.test(rest)) return { ok: false, error: t('Isi dengan angka.') }

  const parts = rest.split(',')
  if (parts.length > 2) return { ok: false, error: t('Format angka tidak dikenali. Contoh: 1.234.567,89') }
  const [whole = '', fraction = ''] = parts
  if (fraction.includes('.')) return { ok: false, error: t('Format angka tidak dikenali. Pakai koma untuk desimal, contoh: 1.234,5') }
  if (whole.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(whole)) {
    return { ok: false, error: t('Format angka tidak dikenali. Titik hanya untuk ribuan (1.234.567); desimal pakai koma.') }
  }
  if (fraction.length > decimals) {
    return { ok: false, error: decimals ? t('Maksimal {decimals} angka desimal.', { decimals }) : t('Tidak boleh ada angka desimal.') }
  }

  const digits = whole.replace(/\./g, '') + fraction.padEnd(decimals, '0')
  const scaled = sign * BigInt(digits || '0')
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER) || scaled < -BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, error: t('Angka terlalu besar.') }
  }
  const value = Number(scaled)
  return { ok: true, value: value === 0 ? 0 : value }
}

/**
 * Regroups thousands in text as it is typed (`1234` → `1.234`, `1.2345` → `12.345`), keeping a minus sign and the
 * decimals after the comma as typed (a trailing comma stays, so `1.234,` can be continued). Text with anything
 * else in it (`Rp`, parentheses, letters), or a comma where no decimals are allowed, comes back unchanged for
 * parseNumber to judge.
 */
export function groupAsTyped(typed: string, { decimals = 0, locale = LOCALE }: { decimals?: number; locale?: Locale } = {}): string {
  const text = notation(typed, locale)
  if (!/^-?[\d.]*(,\d*)?$/.test(text)) return typed
  const comma = text.indexOf(',')
  if (comma >= 0 && decimals === 0) return typed
  const sign = text.startsWith('-') ? '-' : ''
  const whole = (comma >= 0 ? text.slice(0, comma) : text).replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  return notation(`${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${comma >= 0 ? text.slice(comma) : ''}`, locale)
}
