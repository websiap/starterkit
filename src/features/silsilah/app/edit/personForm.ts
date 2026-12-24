// What the person editor holds and sends. Pure, so the rules run in tests (workerd has no DOM).
import { isCalendarDate } from '../../shared/validation'
import type { Person } from '../../shared/types'

export type Precision = Person['birthDatePrecision']
export type Values = {
  displayName: string; gender: Person['gender']; precision: Precision; birthDate: string; deathDate: string; isDeceased: boolean
  birthOrder: string; notes: string; addressLine: string; city: string; province: string; country: string; postalCode: string
}

export const EMPTY: Values = { displayName: '', gender: 'unspecified', precision: 'exact', birthDate: '', deathDate: '', isDeceased: false, birthOrder: '', notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '' }

export const valuesOf = (person: Person): Values => ({
  displayName: person.displayName, gender: person.gender, precision: person.birthDatePrecision, birthDate: person.birthDate ?? '', deathDate: person.deathDate ?? '',
  isDeceased: Boolean(person.isDeceased), birthOrder: person.birthOrderOverride ? String(person.birthOrderOverride) : '', notes: person.notes,
  addressLine: person.addressLine, city: person.city, province: person.province, country: person.country, postalCode: person.postalCode,
})

/**
 * The birth date to store. The field keeps what was typed (a year is typed digit by digit, and a browser without a
 * month picker gives free text); a full year or month becomes the first day of it.
 */
export function birthDateOf({ birthDate, precision }: Pick<Values, 'birthDate' | 'precision'>): string | null {
  if (!birthDate) return null
  if (precision === 'year' && /^\d{4}$/.test(birthDate)) return `${birthDate}-01-01`
  if (precision === 'month' && /^\d{4}-\d{2}$/.test(birthDate)) return `${birthDate}-01`
  return birthDate
}

/** Why the typed birth date cannot be saved, or null. */
export function birthDateProblem(values: Pick<Values, 'birthDate' | 'precision'>): string | null {
  const date = birthDateOf(values)
  if (date === null || isCalendarDate(date)) return null
  if (values.precision === 'year') return 'Tulis tahun lahir dengan 4 angka, misalnya 1950.'
  if (values.precision === 'month') return 'Tulis bulan lahir seperti 1950-08 (tahun lalu bulan).'
  return 'Tanggal lahir tidak valid.'
}

/** The fields to send: everything on create, only what differs from `base` on update. */
export type Payload = Record<string, string | number | boolean | null>

export function payload(values: Values, base: Values | undefined): Payload {
  const all: Payload = {
    displayName: values.displayName, gender: values.gender, birthDate: birthDateOf(values), birthDatePrecision: values.precision,
    deathDate: values.deathDate || null, isDeceased: values.isDeceased || Boolean(values.deathDate), birthOrderOverride: values.birthOrder ? Number(values.birthOrder) : null,
    notes: values.notes, addressLine: values.addressLine, city: values.city, province: values.province, country: values.country, postalCode: values.postalCode,
  }
  if (!base) return all
  const before = payload(base, undefined)
  return Object.fromEntries(Object.entries(all).filter(([key, value]) => value !== before[key]))
}

/** Fields that are one answer together. */
export const FIELD_GROUPS: (keyof Values)[][] = [['birthDate', 'precision'], ['deathDate', 'isDeceased']]

export const FIELD_LABELS: Record<keyof Values, string> = {
  displayName: 'Nama', gender: 'Jenis kelamin', precision: 'Tanggal lahir yang diketahui', birthDate: 'Tanggal lahir', deathDate: 'Tanggal wafat', isDeceased: 'Sudah wafat',
  birthOrder: 'Anak ke-', notes: 'Catatan', addressLine: 'Alamat', city: 'Kota', province: 'Provinsi', country: 'Negara', postalCode: 'Kode pos',
}

const GENDER_TEXT = { female: 'Perempuan', male: 'Laki-laki', unspecified: 'Tidak disebut' } as const

/** A field's value as words, for "they wrote …". */
export function fieldText(values: Values, key: keyof Values): string {
  if (key === 'gender') return GENDER_TEXT[values.gender]
  if (key === 'isDeceased') return values.isDeceased ? 'Ya' : 'Tidak'
  return String(values[key]) || '(kosong)'
}
