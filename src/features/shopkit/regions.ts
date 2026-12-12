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
 */
export async function syncRegions({ sql, storage, write }: Pick<RpcContext, 'sql' | 'storage' | 'write'>): Promise<SyncResult> {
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

  await write(() => storage.transactionSync(() => {
    sql.exec('DELETE FROM shopkit_postal_codes')
    sql.exec('DELETE FROM shopkit_regions')
    for (const r of parsed.regions) sql.exec('INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES (?, ?, ?, ?, ?, ?)', r.code, r.level, r.name, r.parent, r.label, r.search)
    for (const [district, code] of parsed.postalCodes) sql.exec('INSERT INTO shopkit_postal_codes (district, code) VALUES (?, ?)', district, code)
    const now = Date.now()
    sql.exec(`INSERT INTO shopkit_region_sync (id, version, data_source, attribution, etag, synced_at, checked_at, last_error) VALUES (1, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET version = excluded.version, data_source = excluded.data_source, attribution = excluded.attribution,
      etag = excluded.etag, synced_at = excluded.synced_at, checked_at = excluded.checked_at, last_error = NULL`,
    parsed.version, parsed.source, parsed.attribution, response.headers.get('ETag'), now, now)
  }))
  return { changed: true, version: parsed.version }
}

function postalCodes(sql: SqlStorage, district: string) {
  return sql.exec<{ code: string }>('SELECT code FROM shopkit_postal_codes WHERE district = ? ORDER BY code', district).toArray().map((r) => r.code)
}

export function getDistrict(sql: SqlStorage, code: string): District | null {
  const row = sql.exec<{ code: string; name: string; label: string }>('SELECT code, name, label FROM shopkit_regions WHERE code = ? AND level = 3', code).toArray()[0]
  return row ? { ...row, postalCodes: postalCodes(sql, row.code) } : null
}

/**
 * Kecamatan whose full name ("Pakis, Kabupaten Malang, Jawa Timur") holds every word of `q`, in any order. Names that
 * start with the first word come first, then by name. Empty below three letters.
 */
export function searchDistricts(sql: SqlStorage, q: string, limit = 20): District[] {
  return findRegions(sql, q, [3], limit).map((row) => ({ code: row.code, name: row.name, label: row.label, postalCodes: postalCodes(sql, row.code) }))
}

/** Provinces, regencies, and kecamatan matching `q`, broader levels first (for a courier's rate regions). */
export function searchRegions(sql: SqlStorage, q: string, limit = 20): RegionHit[] {
  return findRegions(sql, q, [1, 2, 3], limit).map(({ code, level, label }) => ({ code, level, label }))
}

function findRegions(sql: SqlStorage, q: string, levels: number[], limit: number) {
  const words = searchText(q).split(' ').filter(Boolean).slice(0, 6)
  if (words.join('').length < REGION_SEARCH_MIN) return []
  const escape = (word: string) => word.replace(/[\\%_]/g, '\\$&')
  return sql.exec<{ code: string; level: RegionLevel; name: string; label: string }>(`SELECT code, level, name, label FROM shopkit_regions
    WHERE level IN (${levels.join(', ')}) AND ${words.map(() => `search LIKE ? ESCAPE '\\'`).join(' AND ')}
    ORDER BY CASE WHEN search LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, level, name, label LIMIT ?`,
  ...words.map((word) => `%${escape(word)}%`), `${escape(words[0]!)}%`, limit).toArray()
}
