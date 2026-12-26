// Custom couriers, the shipping settings, and quotes. Runs only inside the Durable Object.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import type { FieldErrors } from './contract'
import { unusedMedia } from './products'
import { hasRegions } from './regions'
import { trackingLink, type OwnTracking, type TrackingLink } from './tracking-link'
import {
  rateFor, shippingCost, type Courier, type CourierInput, type CourierMode, type CourierRate, type CourierRateView, type CourierSummary, type DeliverySetup,
  type ShippingOption, type ShippingSettings, type WeightRounding,
} from './shipping'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type CourierRow = { id: number; name: string; mode: CourierMode; note: string; image: string | null; hidden: number; tracking_url: string }

const ALL = 'Seluruh Indonesia'

function rates(sql: SqlStorage, courierId: number): CourierRate[] {
  return sql.exec<CourierRate>('SELECT region, kind, price, estimate FROM shopkit_courier_rates WHERE courier_id = ? ORDER BY position', courierId).toArray()
}

function views(sql: SqlStorage, list: CourierRate[]): CourierRateView[] {
  return list.map((rate) => {
    if (rate.region === '') return { ...rate, label: ALL, missing: false }
    const row = sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ?', rate.region).toArray()[0]
    return { ...rate, label: row?.label ?? rate.region, missing: !row }
  })
}

const toCourier = (sql: SqlStorage, row: CourierRow): Courier => ({ id: row.id, name: row.name, mode: row.mode, note: row.note, image: row.image, hidden: !!row.hidden, trackingUrl: row.tracking_url, rates: rates(sql, row.id) })

export function listCouriers(sql: SqlStorage): CourierSummary[] {
  return sql.exec<CourierRow>('SELECT * FROM shopkit_couriers ORDER BY position, id').toArray().map((row) => {
    const list = views(sql, rates(sql, row.id))
    return { id: row.id, name: row.name, mode: row.mode, hidden: !!row.hidden, image: row.image, rates: list.length, missing: list.filter((r) => r.missing).length }
  })
}

export function getCourier(sql: SqlStorage, id: number): (Omit<Courier, 'rates'> & { rates: CourierRateView[] }) | null {
  const row = sql.exec<CourierRow>('SELECT * FROM shopkit_couriers WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const courier = toCourier(sql, row)
  return { ...courier, rates: views(sql, courier.rates) }
}

export type CourierSaved = { courier: Courier; unusedImages: string[] }

/** Creates (`id` undefined) or replaces a courier. Null for an unknown id. Regions must exist in the region data. */
export function saveCourier(storage: Storage, input: CourierInput, id?: number): CourierSaved | FieldErrors | null {
  const { sql } = storage
  const old = id === undefined ? null : sql.exec<CourierRow>('SELECT * FROM shopkit_couriers WHERE id = ?', id).toArray()[0]
  if (id !== undefined && !old) return null
  const unknown = input.rates.find((rate) => rate.region !== '' && !sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ?', rate.region).toArray().length
    // A region a later sync removed may stay on a courier being edited; a new one must exist.
    && !(id !== undefined && sql.exec('SELECT 1 FROM shopkit_courier_rates WHERE courier_id = ? AND region = ?', id, rate.region).toArray().length))
  if (unknown) return { errors: { rates: `Wilayah ${unknown.region} tidak ada di data wilayah.` } }
  const saved = storage.transactionSync(() => {
    const courierId = id === undefined
      ? sql.exec<{ id: number }>(`INSERT INTO shopkit_couriers (name, mode, note, image, hidden, tracking_url, position, created_at)
          VALUES (?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM shopkit_couriers), ?) RETURNING id`,
        input.name, input.mode, input.note, input.image, +input.hidden, input.trackingUrl, Date.now()).one().id
      : (sql.exec('UPDATE shopkit_couriers SET name = ?, mode = ?, note = ?, image = ?, hidden = ?, tracking_url = ? WHERE id = ?', input.name, input.mode, input.note, input.image, +input.hidden, input.trackingUrl, id), id)
    sql.exec('DELETE FROM shopkit_courier_rates WHERE courier_id = ?', courierId)
    input.rates.forEach((rate, position) => sql.exec('INSERT INTO shopkit_courier_rates (courier_id, region, position, kind, price, estimate) VALUES (?, ?, ?, ?, ?, ?)',
      courierId, rate.region, position, rate.kind, rate.price, rate.estimate))
    return courierId
  })
  const courier = toCourier(sql, sql.exec<CourierRow>('SELECT * FROM shopkit_couriers WHERE id = ?', saved).one())
  return { courier, unusedImages: old?.image && old.image !== input.image ? unusedMedia(sql, [old.image]) : [] }
}

export function deleteCourier(sql: SqlStorage, id: number): { unusedImages: string[] } | null {
  const row = sql.exec<{ image: string | null }>('DELETE FROM shopkit_couriers WHERE id = ? RETURNING image', id).toArray()[0]
  if (!row) return null
  return { unusedImages: row.image ? unusedMedia(sql, [row.image]) : [] }
}

/** Adds each shipment's Lacak link. Reads the own couriers only when there is a shipment. */
export function withTracking<T extends { courier: string; resi: string }>(sql: SqlStorage, shipments: T[]): (T & { track: TrackingLink | null })[] {
  const own = shipments.length ? sql.exec<OwnTracking>("SELECT name, tracking_url AS url FROM shopkit_couriers WHERE tracking_url <> '' ORDER BY position, id").toArray() : []
  return shipments.map((s) => ({ ...s, track: trackingLink(s.courier, s.resi, own) }))
}

export function shippingSettings(sql: SqlStorage): ShippingSettings {
  return { weightRounding: getSetting(sql, 'shopkit.weightRounding') as WeightRounding, pickup: getSetting(sql, 'shopkit.pickup'), pickupNote: getSetting(sql, 'shopkit.pickupNote') }
}

const SHIPPING_KEYS = { weightRounding: 'shopkit.weightRounding', pickup: 'shopkit.pickup', pickupNote: 'shopkit.pickupNote' } as const

export function saveShippingSettings(storage: Storage, actorId: number, input: unknown): ShippingSettings | FieldErrors {
  if (!input || typeof input !== 'object') return { errors: { form: 'Permintaan tidak valid.' } }
  const values: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  for (const [field, key] of Object.entries(SHIPPING_KEYS)) {
    const checked = validateSetting(registry.settings[key], (input as Record<string, unknown>)[field])
    if (checked.ok) values[key] = checked.value
    else errors[field] = checked.error
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => { for (const [key, value] of Object.entries(values)) putSetting(storage.sql, key, value, actorId) })
  return shippingSettings(storage.sql)
}

/** What a buyer of physical goods needs: region data to pick a kecamatan from, and a visible courier or Ambil di Toko. */
export function deliverySetup(sql: SqlStorage): DeliverySetup {
  return { regions: hasRegions(sql), courier: getSetting(sql, 'shopkit.pickup') || sql.exec('SELECT 1 FROM shopkit_couriers WHERE hidden = 0 LIMIT 1').toArray().length > 0 }
}

/** The same for Home; null for a store that sells only digital products. */
export function deliveryNeeds(sql: SqlStorage): DeliverySetup | null {
  const sells = (digital: 0 | 1) => sql.exec('SELECT 1 FROM shopkit_products WHERE digital = ? AND archived_at IS NULL LIMIT 1', digital).toArray().length > 0
  return !sells(0) && sells(1) ? null : deliverySetup(sql)
}

/**
 * The shipping choices for a kecamatan and a total weight: visible couriers that go there, in their order, then
 * Ambil di Toko when it is on. Checkout and the order write call this, so a price is computed in one place.
 */
export function quoteShipping(sql: SqlStorage, district: string, grams: number): ShippingOption[] {
  if (!sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ? AND level = 3', district).toArray().length) return []
  const { weightRounding, pickup, pickupNote } = shippingSettings(sql)
  const options: ShippingOption[] = []
  for (const row of sql.exec<CourierRow>('SELECT * FROM shopkit_couriers WHERE hidden = 0 ORDER BY position, id').toArray()) {
    const rate = rateFor(rates(sql, row.id), district)
    if (!rate) continue
    options.push({ courierId: row.id, name: row.name, note: row.note, image: row.image, cost: row.mode === 'staff' ? null : shippingCost(rate, grams, weightRounding), estimate: rate.estimate, pickup: false })
  }
  if (pickup) options.push({ courierId: null, name: 'Ambil di Toko', note: pickupNote, image: null, cost: 0, estimate: '', pickup: true })
  return options
}
