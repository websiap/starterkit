// Types, limits, and input checks shared by the server and the browser (docs/armada/SPEC.md): no React, Hono, or
// database imports.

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
