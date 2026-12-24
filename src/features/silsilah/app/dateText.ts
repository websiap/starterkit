import type { Person } from '../shared/types'

const FORMATS = {
  exact: { day: 'numeric', month: 'short', year: 'numeric' },
  month: { month: 'long', year: 'numeric' },
  year: { year: 'numeric' },
} as const

/** A stored date as words, no more exact than what is known. Dates are calendar days, so no time zone shifts them. */
export const dateText = (value: string, precision: Person['birthDatePrecision'] = 'exact') =>
  new Intl.DateTimeFormat('id-ID', { ...FORMATS[precision], timeZone: 'UTC' }).format(new Date(value))
