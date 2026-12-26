// Shipping costs for custom couriers: weights, rounding, and the rate for a kecamatan. Pure: the admin's "Cek ongkir",
// checkout, and the order write compute a cost the same way. Weights are grams, money is rupiah.
import type { FieldErrors } from './contract'
import { parseTrackingUrl } from './tracking-link'

export type WeightRounding = 'ceil' | 'tolerance' | 'exact'
export const WEIGHT_ROUNDING: { value: WeightRounding; label: string }[] = [
  { value: 'ceil', label: 'Bulatkan ke atas per kg (1,01 kg → 2 kg)' },
  { value: 'tolerance', label: 'Toleransi 0,3 kg (1,3 kg → 1 kg, 1,31 kg → 2 kg)' },
  { value: 'exact', label: 'Tanpa pembulatan (1,25 kg → 1,25 kg)' },
]

export type RateKind = 'flat' | 'per_kg'
/** `region` is '' for all of Indonesia, or a province, regency, or kecamatan code. */
export type CourierRate = { region: string; kind: RateKind; price: number; estimate: string }
export type CourierMode = 'checkout' | 'staff'
/** `trackingUrl`: Alamat lacak, '' when the courier has none. */
export type CourierInput = { name: string; mode: CourierMode; note: string; image: string | null; hidden: boolean; trackingUrl: string; rates: CourierRate[] }
export type Courier = CourierInput & { id: number }
/** A rate as the admin shows it: with its region's label, and whether the region data still has the code. */
export type CourierRateView = CourierRate & { label: string; missing: boolean }
export type CourierSummary = { id: number; name: string; mode: CourierMode; hidden: boolean; image: string | null; rates: number; missing: number }

/** One choice at checkout. `cost` is null when the staff sets it later ("Dihitung oleh Staf"). */
export type ShippingOption = { courierId: number | null; name: string; note: string; image: string | null; cost: number | null; estimate: string; pickup: boolean }

/** Which of the two things checkout needs for physical goods are there: region data, and a way to get them. */
export type DeliverySetup = { regions: boolean; courier: boolean }

export type ShippingSettings = { weightRounding: WeightRounding; pickup: boolean; pickupNote: string }

export const COURIER_LIMITS = { name: 60, note: 300, estimate: 40, rates: 300, price: 100_000_000 } as const

/** Volume weight in grams, from centimetres: P × L × T / 6000 kg. Null without all three sizes. */
export function volumeGrams(length: number | null, width: number | null, height: number | null): number | null {
  if (!length || !width || !height) return null
  return Math.ceil((length * width * height) / 6)
}

/** The weight one order line counts for: the larger of actual and volume weight, times the quantity. */
export function lineGrams(grams: number, size: { length: number | null; width: number | null; height: number | null }, qty: number) {
  return Math.max(grams, volumeGrams(size.length, size.width, size.height) ?? 0) * qty
}

/** Kilograms a per-kg rate charges for, at least one. */
export function chargeableKg(grams: number, rounding: WeightRounding): number {
  const kg = grams / 1000
  if (rounding === 'exact') return Math.max(1, kg)
  if (rounding === 'ceil') return Math.max(1, Math.ceil(kg))
  const whole = Math.floor(grams / 1000)
  return Math.max(1, whole + (grams - whole * 1000 > 300 ? 1 : 0))
}

const holds = (region: string, district: string) => region === '' || district === region || district.startsWith(`${region}.`)

/** The rate of the most specific region holding the kecamatan, or null when the courier does not go there. */
export function rateFor<T extends CourierRate>(rates: T[], district: string): T | null {
  let best: T | null = null
  for (const rate of rates) if (holds(rate.region, district) && (!best || rate.region.length > best.region.length)) best = rate
  return best
}

export function shippingCost(rate: CourierRate, grams: number, rounding: WeightRounding): number {
  return rate.kind === 'flat' ? rate.price : Math.round(rate.price * chargeableKg(grams, rounding))
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const REGION = /^(\d{2}(\.\d{2}(\.\d{2})?)?)?$/

/** Checks a courier form. Region codes are checked against the region data by the server. */
export function parseCourier(value: unknown): { value: CourierInput } | FieldErrors {
  if (!isRecord(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const errors: Record<string, string> = {}
  const L = COURIER_LIMITS
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (!name || name.length > L.name) errors.name = `Isi nama kurir (maks. ${L.name} karakter).`
  const mode = value.mode === 'staff' ? 'staff' : value.mode === 'checkout' ? 'checkout' : null
  if (!mode) errors.mode = 'Pilih cara menghitung tarif.'
  const note = typeof value.note === 'string' ? value.note.trim() : ''
  if (note.length > L.note) errors.note = `Catatan maks. ${L.note} karakter.`
  const image = value.image === null || value.image === undefined || value.image === '' ? null : typeof value.image === 'string' && /^m-[0-9a-f]{32}\.(webp|jpg|png)$/.test(value.image) ? value.image : undefined
  if (image === undefined) errors.image = 'Gambar tidak valid.'
  const tracking = parseTrackingUrl(value.trackingUrl)
  if ('error' in tracking) errors.trackingUrl = tracking.error

  const rates: CourierRate[] = []
  if (!Array.isArray(value.rates) || value.rates.length === 0 || value.rates.length > L.rates) errors.rates = `Tambahkan 1 sampai ${L.rates} wilayah.`
  else {
    const seen = new Set<string>()
    for (const [i, raw] of value.rates.entries()) {
      const region = isRecord(raw) && typeof raw.region === 'string' ? raw.region : null
      const kind = isRecord(raw) && (raw.kind === 'flat' || raw.kind === 'per_kg') ? raw.kind : null
      const price = isRecord(raw) ? raw.price : null
      const estimate = isRecord(raw) && typeof raw.estimate === 'string' ? raw.estimate.trim() : ''
      const priced = mode === 'staff' ? price === null || price === undefined || price === 0 : Number.isInteger(price) && (price as number) >= 0 && (price as number) <= L.price
      if (region === null || !REGION.test(region) || !kind || !priced || estimate.length > L.estimate) { errors.rates = `Wilayah ke-${i + 1} tidak valid.`; break }
      if (seen.has(region)) { errors.rates = `Wilayah ke-${i + 1} sudah ada di daftar.`; break }
      seen.add(region)
      rates.push({ region, kind, price: mode === 'staff' ? 0 : price as number, estimate })
    }
  }
  if (Object.keys(errors).length || 'error' in tracking) return { errors }
  return { value: { name, mode: mode!, note, image: image!, hidden: value.hidden === true, trackingUrl: tracking.value, rates } }
}
