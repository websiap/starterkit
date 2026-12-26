// Apps > Pelacakan: the ids and the mode. Runs only inside the Durable Object.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import { storefrontCacheOf } from './cache'
import type { FieldErrors } from './contract'
import { TRACKING_KEYS, type Tracking } from './tracking'

const fields = Object.keys(TRACKING_KEYS) as (keyof Tracking)[]

export function trackingSettings(sql: SqlStorage): Tracking {
  return storefrontCacheOf(sql).tracking ??= Object.fromEntries(fields.map((field) => [field, getSetting(sql, TRACKING_KEYS[field])])) as Tracking
}

/** Null when no id is set: pages load nothing and ask nothing. */
export function storeTracking(sql: SqlStorage): Tracking | null {
  const tracking = trackingSettings(sql)
  return tracking.meta || tracking.tiktok || tracking.google ? tracking : null
}

export function saveTracking(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, actorId: number, input: unknown): Tracking | FieldErrors {
  const values: Partial<Record<keyof Tracking, unknown>> = {}, errors: Record<string, string> = {}
  for (const field of fields) {
    const value = (input as Partial<Record<keyof Tracking, unknown>> | null)?.[field]
    const checked = validateSetting(registry.settings[TRACKING_KEYS[field]], typeof value === 'string' ? value.trim() : value)
    if (checked.ok) values[field] = checked.value
    else errors[field] = checked.error
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => { for (const field of fields) putSetting(storage.sql, TRACKING_KEYS[field], values[field], actorId) })
  return values as Tracking
}
