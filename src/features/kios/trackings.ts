// The store's tracking settings as pages read them (SPEC 20), Durable Object only.
import { getSetting } from '@/features/settings/server'
import type { Tracking, TrackingMode } from './tracking'

export function trackingOf(sql: SqlStorage): Tracking | null {
  const meta = getSetting(sql, 'kios.metaPixelId'), google = getSetting(sql, 'kios.googleId')
  return meta || google ? { meta, google, mode: getSetting(sql, 'kios.trackingMode') as TrackingMode } : null
}
