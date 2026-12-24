// Types, limits, and input checks shared by the server and the browser (docs/armada/SPEC.md): no React, Hono, or
// database imports.
import type { ListPage } from '@/features/list/contract'
import type { Action, Shown } from './status'

/** A refused request, with the message shown to the person. */
export type Failure = { error: string; status: 400 | 403 | 404 | 409 }
export const isFailure = (value: unknown): value is Failure => typeof value === 'object' && value !== null && 'error' in value && 'status' in value
export const invalid = (error: string): Failure => ({ error, status: 400 })
export const conflict = (error: string): Failure => ({ error, status: 409 })
export const missing = (error: string): Failure => ({ error, status: 404 })

export const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const whole = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

// Cars (SPEC 9)

export const FUELS = [
  { value: 'bensin', label: 'Bensin' },
  { value: 'solar', label: 'Solar' },
  { value: 'listrik', label: 'Listrik' },
  { value: 'hibrida', label: 'Hibrida' },
] as const
export type Fuel = (typeof FUELS)[number]['value']
export const fuelLabel = (fuel: Fuel | null) => FUELS.find((item) => item.value === fuel)?.label ?? null
export const FEATURES = ['AC', 'Radio', 'Bluetooth', 'USB'] as const
export type Feature = (typeof FEATURES)[number]

export const CAR_LIMITS = { name: 100, plate: 15, seats: 60, notes: 1000 } as const

export type CarInput = { name: string; plate: string; seats: number; fuel: Fuel | null; features: Feature[]; notes: string; available: boolean }
export type Car = CarInput & { id: number }

/** `b 1234  xy` → `B 1234 XY`. */
export const plateOf = (typed: string) => typed.trim().replace(/\s+/g, ' ').toUpperCase()

export function parseCar(value: unknown): CarInput | Failure {
  const input = record(value)
  if (!input) return invalid('Data mobil tidak valid.')
  const name = text(input.name), plate = plateOf(text(input.plate)), notes = text(input.notes)
  if (!name) return invalid('Nama wajib diisi.')
  if (name.length > CAR_LIMITS.name) return invalid(`Nama paling panjang ${CAR_LIMITS.name} karakter.`)
  if (!plate) return invalid('Nomor polisi wajib diisi.')
  if (plate.length > CAR_LIMITS.plate) return invalid(`Nomor polisi paling panjang ${CAR_LIMITS.plate} karakter.`)
  if (!whole(input.seats, 1, CAR_LIMITS.seats)) return invalid(`Jumlah kursi harus 1 sampai ${CAR_LIMITS.seats}.`)
  if (notes.length > CAR_LIMITS.notes) return invalid(`Catatan paling panjang ${CAR_LIMITS.notes} karakter.`)
  const fuel = input.fuel ?? null
  if (fuel !== null && !FUELS.some((item) => item.value === fuel)) return invalid('Bahan bakar tidak dikenal.')
  const chosen = input.features ?? []
  if (!Array.isArray(chosen) || chosen.some((item) => !FEATURES.includes(item as Feature))) return invalid('Fitur tidak dikenal.')
  if (typeof input.available !== 'boolean') return invalid('Pilih tersedia atau tidak.')
  return { name, plate, seats: input.seats, fuel: fuel as Fuel | null, features: FEATURES.filter((item) => chosen.includes(item)), notes, available: input.available }
}

// Bookings (SPEC 3, 5, 6)

export const PURPOSES = [
  { value: 'dinas', label: 'Dinas' },
  { value: 'pribadi', label: 'Pribadi' },
] as const
export type Purpose = (typeof PURPOSES)[number]['value']
export const purposeLabel = (purpose: Purpose) => PURPOSES.find((item) => item.value === purpose)!.label

export const BOOKING_LIMITS = { destination: 500, distance: 10_000, note: 500 } as const

/** What the form sends. Times are the office's wall clock (`2027-03-10T09:00`); only the server makes instants of them. */
export type BookingInput = {
  car_id: number; start: string; end: string
  purpose: Purpose; destination: string; distance_km: number | null
  /** The booker, when an admin books for somebody else. */
  user_id: number | null
}

/** What an admin may change: everything but the booker. */
export type BookingChange = Omit<BookingInput, 'user_id'>

/** A booking as its booker and admins see it. Instants are UTC ISO text. */
export type Booking = {
  id: number
  car: { id: number; name: string; plate: string; available: boolean }
  booker: { id: number; name: string }
  starts_at: string; ends_at: string
  /** When it stops holding the car: `ends_at`, or earlier when it was finished early. */
  held_until: string
  purpose: Purpose; destination: string; distance_km: number | null
  shown: Shown
  /** `running`: approved and under way. `late`: still waiting after its start. */
  mark: 'running' | 'late' | null
  created_at: string
}

/** `ended` and `expired` are not stored: the last line of a booking whose time passed. */
export type LogAction = 'created' | 'approved' | 'rejected' | 'cancelled' | 'reopened' | 'changed' | 'finished' | 'ended' | 'expired'
/** `actor` is null for the app itself ("Sistem"). */
export type LogLine = { action: LogAction; actor: string | null; note: string | null; at: string }
export type BookingDetail = Booking & { own: boolean; history: LogLine[]; actions: Action[] }

export type BookingPage = ListPage<Booking> & { counts: { pending: number; approved: number } }

const isId = (value: unknown): value is number => whole(value, 1, Number.MAX_SAFE_INTEGER)

/** The fields of a booking besides its booker. Whether the times are real and allowed is checked with the office's clock (bookings.ts). */
export function parseBooking(value: unknown): BookingInput | Failure {
  const input = record(value)
  if (!input) return invalid('Data pesanan tidak valid.')
  const destination = text(input.destination), distance = input.distance_km ?? null, booker = input.user_id ?? null
  if (!isId(input.car_id)) return invalid('Pilih mobil.')
  if (typeof input.start !== 'string' || typeof input.end !== 'string') return invalid('Isi waktu mulai dan selesai.')
  if (!PURPOSES.some((item) => item.value === input.purpose)) return invalid('Pilih Dinas atau Pribadi.')
  if (!destination) return invalid('Tujuan wajib diisi.')
  if (destination.length > BOOKING_LIMITS.destination) return invalid(`Tujuan paling panjang ${BOOKING_LIMITS.destination} karakter.`)
  if (distance !== null && !whole(distance, 1, BOOKING_LIMITS.distance)) return invalid('Perkiraan jarak harus 1 sampai 10.000 km.')
  if (booker !== null && !isId(booker)) return invalid('Pemesan tidak valid.')
  return { car_id: input.car_id, start: input.start, end: input.end, purpose: input.purpose as Purpose, destination, distance_km: distance, user_id: booker }
}

/** The optional note of an action: trimmed, null when empty. */
export function parseNote(value: unknown): { note: string | null } | Failure {
  const note = text(record(value)?.note)
  return note.length > BOOKING_LIMITS.note ? invalid(`Catatan paling panjang ${BOOKING_LIMITS.note} karakter.`) : { note: note || null }
}

// Calendar and home (SPEC 10, 11)

/** All that anybody learns of a booking from the calendar. `held_until` is when it ended, or will end. */
export type CalendarEntry = {
  id: number; car: { id: number; name: string }; booker: string; own: boolean
  starts_at: string; held_until: string; purpose: Purpose; shown: Shown
}
export type Calendar = { entries: CalendarEntry[]; cars: { id: number; name: string }[] }

/** For everyone, without names. The average and the most booked cars count the last 30 days. */
export type Figures = {
  cars: number; in_use: number; free: number; upcoming: number
  average_minutes: number | null
  popular: { name: string; plate: string; bookings: number }[]
}
/** `waiting`: how many requests wait for an admin; null for employees. */
export type Home = { own: Booking[]; waiting: number | null; figures: Figures }

// Notifications (SPEC 12)

/** `waiting` and `withdrawn` go to admins, the others to the booker. */
export type NotificationKind = 'waiting' | 'withdrawn' | 'approved' | 'rejected' | 'reopened' | 'changed' | 'finished' | 'cancelled' | 'booked'
export const NOTIFICATION_LIMIT = 100
export type NotificationItem = {
  id: number; kind: NotificationKind; at: string; unread: boolean
  actor: string
  /** Why it was rejected or cancelled. */
  reason: string | null
  booking: { id: number; car: string; starts_at: string; ends_at: string; booker: string }
}

/** `{ id }` for one, `{ until }` for everything up to that one. */
export function parseRead(value: unknown): { id: number } | { until: number } | Failure {
  const input = record(value)
  if (isId(input?.id)) return { id: input.id }
  return isId(input?.until) ? { until: input.until } : invalid('Notifikasi tidak valid.')
}

// Usage report (SPEC 13)

/** One booking within a month. `minutes` are those of the month; `distance_km` is null when it started in an earlier one. */
export type UsageLine = {
  car: { id: number; name: string; plate: string }; booker: string; purpose: Purpose; destination: string
  starts_at: string; held_until: string; shown: Shown; started_here: boolean
  minutes: number; distance_km: number | null
}
/** `dinas` and `pribadi` are minutes. */
export type ReportSums = { bookings: number; dinas: number; pribadi: number; km: number }
export type ReportRow = ReportSums & { car: { id: number; name: string; plate: string } }
export type Report = { cars: ReportRow[]; total: ReportSums }
