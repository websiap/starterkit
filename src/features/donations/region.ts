// The institution's region choices (INVENTORY 15.2, 15.8; PLAN phase 8 item 5): the timezone a date is shown in, and the
// currency a page without a campaign falls back to. Both are settings, and both are closed vocabularies — a zone name is
// used to build an Intl formatter, so it must come from this list and never from free text.
import { getSetting } from '@/features/settings/read'
import type { Currency } from './money'

export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB', offset: 7 },
  { value: 'Asia/Makassar', label: 'WITA', offset: 8 },
  { value: 'Asia/Jayapura', label: 'WIT', offset: 9 },
  { value: 'Asia/Kuala_Lumpur', label: 'MYT', offset: 8 },
] as const

export type Timezone = (typeof TIMEZONES)[number]['value']

export const timezoneOf = (sql: SqlStorage): Timezone => {
  const value = String(getSetting(sql, 'donations.timezone') ?? 'Asia/Jakarta')
  return TIMEZONES.some(zone => zone.value === value) ? value as Timezone : 'Asia/Jakarta'
}

/** The calendar year an instant falls in, in the institution's zone: a gift confirmed at 23:30 WIB is this year's. */
export function yearIn(epochMs: number, zone: Timezone): number {
  const offset = TIMEZONES.find(one => one.value === zone)?.offset ?? 7
  return new Date(epochMs + offset * 3_600_000).getUTCFullYear()
}

/** The calendar date `YYYY-MM-DD` an instant falls on, in the institution's zone: a deadline's last day ends at
 *  local midnight, not at UTC midnight (which is 07:00 in Jakarta). */
export function dateIn(epochMs: number, zone: Timezone): string {
  const offset = TIMEZONES.find(one => one.value === zone)?.offset ?? 7
  return new Date(epochMs + offset * 3_600_000).toISOString().slice(0, 10)
}

/** The currency of a page that has no campaign of its own — the zakat calculator, say. History keeps its own currency. */
export const currencyOf = (sql: SqlStorage): Currency => getSetting(sql, 'donations.defaultCurrency') === 'MYR' ? 'MYR' : 'IDR'
