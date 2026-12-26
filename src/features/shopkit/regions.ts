// The local copy of the region data, read from the wilayah app. Runs only inside the Durable Object. The sync is a
// `steps` method: it calls the network, then takes the write lock only to record what it got.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import type { FieldErrors } from './contract'
import { parseRegionExport, REGION_SEARCH_MIN, searchText, type District, type RegionHit, type RegionLevel, type RegionStatus } from './region-data'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type SyncRow = { version: string | null; data_source: string | null; attribution: string | null; etag: string | null; synced_at: number | null; checked_at: number | null }

const TIMEOUT = 15_000
/** How long Home waits before it asks by itself again, after an attempt that brought nothing. */
const FIRST_RETRY = 60 * 60_000

/** Whether the store has region data. One row read: a sync writes every region in one transaction. */
export const hasRegions = (sql: SqlStorage) => sql.exec('SELECT 1 FROM shopkit_regions LIMIT 1').toArray().length > 0

function syncRow(sql: SqlStorage): SyncRow | undefined {
  return sql.exec<SyncRow>('SELECT version, data_source, attribution, etag, synced_at, checked_at FROM shopkit_region_sync WHERE id = 1').toArray()[0]
}

export function regionStatus(sql: SqlStorage): RegionStatus {
  const row = syncRow(sql)
  const levels = Object.fromEntries(sql.exec<{ level: number; n: number }>('SELECT level, count(*) AS n FROM shopkit_regions GROUP BY level').toArray().map((r) => [r.level, r.n]))
  return {
    source: getSetting(sql, 'shopkit.regionSource'),
    version: row?.version ?? null, dataSource: row?.data_source ?? null, attribution: row?.attribution ?? null,
    syncedAt: row?.synced_at ?? null, checkedAt: row?.checked_at ?? null,
    counts: {
      provinces: levels[1] ?? 0, regencies: levels[2] ?? 0, districts: levels[3] ?? 0,
      postalCodes: sql.exec<{ n: number }>('SELECT count(DISTINCT code) AS n FROM shopkit_postal_codes').one().n,
    },
  }
}

/** Sumber data wilayah: the base URL of a wilayah app, without a trailing slash. */
export function saveRegionSource(storage: Storage, actorId: number, input: unknown): RegionStatus | FieldErrors {
  const raw = input && typeof input === 'object' ? (input as { source?: unknown }).source : undefined
  const source = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : raw
  const checked = validateSetting(registry.settings['shopkit.regionSource'], source)
  if (!checked.ok) return { errors: { source: checked.error } }
  putSetting(storage.sql, 'shopkit.regionSource', checked.value, actorId)
  return regionStatus(storage.sql)
}

function markChecked(sql: SqlStorage, error: string | null) {
  sql.exec(`INSERT INTO shopkit_region_sync (id, checked_at, last_error) VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET checked_at = excluded.checked_at, last_error = excluded.last_error`, Date.now(), error)
}

export type SyncResult = { changed: boolean; version: string | null } | { error: string }

/**
 * Asks the wilayah app for its data version; when it differs from ours, downloads the export (sending the stored
 * ETag) and replaces every region and postal code in one transaction. The old data stays when anything fails.
 *
 * Replacing writes 19,400 rows, counted as about 39,000 with their indexes (measured 2026-12-26): more than a third
 * of the Free Plan's day. So nothing is written while the version is the same, or when another request wrote it
 * meanwhile. `first` is a new store's own attempt, made when staff open Home: it does nothing once there is data, and
 * at most one runs per hour, however many tabs ask.
 */
export async function syncRegions({ sql, storage, write }: Pick<RpcContext, 'sql' | 'storage' | 'write'>, first = false): Promise<SyncResult> {
  if (first && !await write(() => {
    const last = syncRow(sql)?.checked_at ?? null
    if (hasRegions(sql) || (last !== null && Date.now() - last < FIRST_RETRY)) return false
    markChecked(sql, null)
    return true
  })) return { changed: false, version: syncRow(sql)?.version ?? null }
  const source = getSetting(sql, 'shopkit.regionSource')
  const current = syncRow(sql)
  const fail = async (error: string): Promise<SyncResult> => { await write(() => markChecked(sql, error)); return { error } }
  const unchanged = async (): Promise<SyncResult> => { await write(() => markChecked(sql, null)); return { changed: false, version: current?.version ?? null } }
  const get = async (path: string, headers: Record<string, string> = {}) => {
    try { return await fetch(`${source}${path}`, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(TIMEOUT) }) } catch { return null }
  }

  const versionResponse = await get('/api/v1/version.json')
  if (!versionResponse?.ok) return fail(`Data wilayah tidak bisa diambil (${versionResponse ? `HTTP ${versionResponse.status}` : 'tidak terhubung'}). Coba lagi nanti.`)
  const version = await versionResponse.json().then((v) => (v as { version?: unknown }).version, () => null)
  if (typeof version !== 'string' || !version) return fail('Data wilayah ditolak: versi tidak terbaca.')
  if (version === current?.version) return unchanged()

  const response = await get('/api/v1/export/districts.json', current?.etag ? { 'If-None-Match': current.etag } : {})
  if (response?.status === 304) return unchanged()
  if (!response?.ok) return fail(`Data wilayah tidak bisa diambil (${response ? `HTTP ${response.status}` : 'tidak terhubung'}). Coba lagi nanti.`)
  const parsed = parseRegionExport(await response.json().catch(() => null))
  if ('error' in parsed) return fail(`Data wilayah ditolak: ${parsed.error}`)

  const changed = await write(() => storage.transactionSync(() => {
    // Another request may have finished while this one was downloading.
    if ((syncRow(sql)?.synced_at ?? null) !== (current?.synced_at ?? null)) return false
    sql.exec('DELETE FROM shopkit_postal_codes')
    sql.exec('DELETE FROM shopkit_regions')
    for (const r of parsed.regions) sql.exec('INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES (?, ?, ?, ?, ?, ?)', r.code, r.level, r.name, r.parent, r.label, r.search)
    for (const [district, code] of parsed.postalCodes) sql.exec('INSERT INTO shopkit_postal_codes (district, code) VALUES (?, ?)', district, code)
    const now = Date.now()
    sql.exec(`INSERT INTO shopkit_region_sync (id, version, data_source, attribution, etag, synced_at, checked_at, last_error) VALUES (1, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET version = excluded.version, data_source = excluded.data_source, attribution = excluded.attribution,
      etag = excluded.etag, synced_at = excluded.synced_at, checked_at = excluded.checked_at, last_error = NULL`,
    parsed.version, parsed.source, parsed.attribution, response.headers.get('ETag'), now, now)
    regionCache.delete(sql)
    return true
  }))
  return { changed, version: syncRow(sql)?.version ?? null }
}

type RegionRow = { code: string; level: RegionLevel; name: string; label: string; search: string }
type RegionIndex = {
  all: RegionRow[]
  byDistrict: Map<string, { code: string; name: string; label: string }>
  postalByDistrict: Map<string, string[]>
}

// Per-DO-instance in-memory index of shopkit_regions + shopkit_postal_codes (~7,800 rows).
// Eliminates full-table LIKE '%q%' SQLite scans on every checkout autocomplete search.
// Keyed by SqlStorage so fresh test databases never leak; invalidated on syncRegions().
const regionCache = new WeakMap<SqlStorage, RegionIndex>()

function regionIndex(sql: SqlStorage): RegionIndex {
  const cached = regionCache.get(sql)
  if (cached) return cached
  const all = sql.exec<RegionRow>('SELECT code, level, name, label, search FROM shopkit_regions ORDER BY level, name, label').toArray()
  const byDistrict = new Map<string, { code: string; name: string; label: string }>()
  for (const r of all) {
    if (r.level === 3) byDistrict.set(r.code, { code: r.code, name: r.name, label: r.label })
  }
  const postalByDistrict = new Map<string, string[]>()
  for (const row of sql.exec<{ district: string; code: string }>('SELECT district, code FROM shopkit_postal_codes ORDER BY district, code').toArray()) {
    const list = postalByDistrict.get(row.district)
    if (list) list.push(row.code)
    else postalByDistrict.set(row.district, [row.code])
  }
  const index: RegionIndex = { all, byDistrict, postalByDistrict }
  regionCache.set(sql, index)
  return index
}

export function getDistrict(sql: SqlStorage, code: string): District | null {
  const index = regionIndex(sql)
  const row = index.byDistrict.get(code)
  return row ? { ...row, postalCodes: index.postalByDistrict.get(row.code) ?? [] } : null
}

/**
 * Kecamatan whose full name ("Pakis, Kabupaten Malang, Jawa Timur") holds every word of `q`, in any order. Names that
 * start with the first word come first, then by name. Empty below three letters; null without region data.
 */
export function searchDistricts(sql: SqlStorage, q: string, limit = 20): District[] | null {
  if (!hasRegions(sql)) return null
  const index = regionIndex(sql)
  return findRegions(index, q, [3], limit).map((row) => ({
    code: row.code, name: row.name, label: row.label, postalCodes: index.postalByDistrict.get(row.code) ?? [],
  }))
}

/** Provinces, regencies, and kecamatan matching `q`, broader levels first (for a courier's rate regions). */
export function searchRegions(sql: SqlStorage, q: string, limit = 20): RegionHit[] {
  return findRegions(regionIndex(sql), q, [1, 2, 3], limit).map(({ code, level, label }) => ({ code, level, label }))
}

function findRegions(index: RegionIndex, q: string, levels: number[], limit: number) {
  const words = searchText(q).split(' ').filter(Boolean).slice(0, 6)
  if (words.join('').length < REGION_SEARCH_MIN) return []
  const first = words[0]!
  const prefix: RegionRow[] = []
  const rest: RegionRow[] = []
  for (const row of index.all) {
    if (!levels.includes(row.level)) continue
    let ok = true
    for (let i = 0; i < words.length; i++) {
      if (!row.search.includes(words[i]!)) { ok = false; break }
    }
    if (!ok) continue
    if (row.search.startsWith(first)) {
      prefix.push(row)
      if (prefix.length >= limit) return prefix
    } else if (prefix.length + rest.length < limit) {
      rest.push(row)
    }
  }
  return prefix.length >= limit ? prefix.slice(0, limit) : prefix.concat(rest.slice(0, limit - prefix.length))
}
