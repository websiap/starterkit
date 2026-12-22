// Pengaturan > General and the order-number counter. Runs only inside the Durable Object.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import { GENERAL_KEYS, type FieldErrors, type GeneralSettings } from './contract'
import { invalidateStorefrontCache, storefrontCacheOf } from './cache'
import { runningPo } from './po-admin'
import { formatInvoice, localDate, periodKey, type InvoiceFormat } from './invoice'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Field = keyof GeneralSettings

const fields = Object.keys(GENERAL_KEYS) as Field[]

export function general(sql: SqlStorage): GeneralSettings {
  const cache = storefrontCacheOf(sql)
  if (cache.general) return cache.general
  const result = Object.fromEntries(fields.map((field) => [field, getSetting(sql, GENERAL_KEYS[field])])) as GeneralSettings
  cache.general = result
  return result
}

/** Saves every field of the page at once. Nothing is written when one is invalid; `errors` is keyed by field. */
export function saveGeneral(storage: Storage, actorId: number, input: unknown): GeneralSettings | FieldErrors {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { errors: { form: 'Permintaan tidak valid.' } }
  const values: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const checked = validateSetting(registry.settings[GENERAL_KEYS[field]], (input as Record<string, unknown>)[field])
    if (checked.ok) values[field] = checked.value
    else errors[field] = checked.error
  }
  if (!errors.expiryWarning && values.expiryWarning !== 'never' && values.expireAfter !== 'never'
    && Number(values.expiryWarning) >= Number(values.expireAfter)) {
    errors.expiryWarning = 'Peringatan harus lebih awal dari waktu expired.'
  }
  if (!errors.storeDistrict && values.storeDistrict
    && !storage.sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ? AND level = 3', values.storeDistrict).toArray().length) {
    errors.storeDistrict = 'Pilih kecamatan dari daftar.'
  }
  if (values.poList === false && getSetting(storage.sql, 'shopkit.poList')) {
    const running = runningPo(storage.sql)
    if (running) errors.poList = `Periode "${running}" masih berjalan. Selesaikan atau batalkan dulu.`
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => {
    for (const field of fields) putSetting(storage.sql, GENERAL_KEYS[field], values[field], actorId)
  })
  invalidateStorefrontCache(storage.sql)
  return general(storage.sql)
}

/**
 * The next order number for `now` in the store's format, prefix, and time zone. Call it inside the write that
 * creates the order. Each format and period has its own counter, starting at "Nomor mulai".
 */
export function nextInvoiceNumber(sql: SqlStorage, now: number): string {
  const format = getSetting(sql, 'shopkit.invoiceFormat') as InvoiceFormat
  const day = localDate(now, getSetting(sql, 'shopkit.timezone'))
  const start = getSetting(sql, 'shopkit.invoiceStart')
  const key = `invoice:${format}:${periodKey(format, day)}`
  const { last } = sql.exec<{ last: number }>(`INSERT INTO shopkit_counters (key, last) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET last = max(last + 1, ?) RETURNING last`, key, start, start).one()
  return formatInvoice(format, getSetting(sql, 'shopkit.invoicePrefix'), day, last)
}
