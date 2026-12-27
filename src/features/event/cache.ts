// Per-DO-instance in-memory cache for Event's read-mostly public pages and ticket availability queries.
// Keyed by SqlStorage so fresh test DBs never leak. Invalidated synchronously on every write via plugin.afterWrite,
// and time-sensitive views (events, tickets, organizer page) also carry a short 15s TTL so hold expiries and
// sales-window boundaries stay fresh even between writes while absorbing viral ticket-launch bursts.
import type { OrganizerDesign, OrganizerPage, PublicEvent, WaitingRefunds } from './contract'
import type { HeldRow, PublicCategory } from './checkout'

export const PUBLIC_EVENT_PAGE_CACHE_CONTROL = 'public, max-age=30, stale-while-revalidate=120'
export const PUBLIC_EVENT_API_CACHE_CONTROL = 'public, max-age=15, stale-while-revalidate=60'
export const PUBLIC_TICKETS_API_CACHE_CONTROL = 'public, max-age=10, stale-while-revalidate=30'

export const DO_PUBLIC_TTL_MS = 15_000
/** Held units change with a write (which clears the cache) or when a hold lapses; this only bounds what a payment alarm changes. */
export const DO_STOCK_TTL_MS = 5 * 60_000
const MAX_MAP_ENTRIES = 200

type Timed<T> = { value: T; expiresAt: number }

export type EventPublicCache = {
  organizerDesign?: OrganizerDesign
  organizerPage?: Timed<OrganizerPage> & { title: string }
  events: Map<string, Timed<PublicEvent | null>>
  tickets: Map<string, Timed<PublicCategory[] | null>>
  /** Held units per event, for the prices on the organizer page. */
  stock: Map<number, Timed<HeldRow[]>>
  /** Orders that wait for a refund, per event, for the organizer's dashboards. */
  refunds?: Timed<WaitingRefunds[]>
}

const caches = new WeakMap<SqlStorage, EventPublicCache>()

export function eventCacheOf(sql: SqlStorage): EventPublicCache {
  let entry = caches.get(sql)
  if (!entry) {
    entry = { events: new Map(), tickets: new Map(), stock: new Map() }
    caches.set(sql, entry)
  }
  return entry
}

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_MAP_ENTRIES && !map.has(key)) map.clear()
  map.set(key, value)
}

export function invalidateEventCache(sql: SqlStorage): void {
  caches.delete(sql)
}
