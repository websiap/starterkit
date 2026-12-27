// Pieces shared by the public pages (Hono JSX, rendered on the server, no client JavaScript).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { ChangeSummary } from '../changes'
import type { Level } from '../contract'
import { readJson } from '../files'

export type Version = {
  version: string
  source: string
  source_edited: Record<'wilayah' | 'wilayah_kodepos', string | null>
  source_commits: Record<'wilayah' | 'wilayah_kodepos', string>
  counts: Record<Level | 'postal_codes', number>
  attribution: string
}

export const LEVEL_LABEL: Record<Level, string> = {
  province: 'Provinsi',
  regency: 'Kabupaten/kota',
  district: 'Kecamatan',
  village: 'Desa/kelurahan',
}

const numberFormat = new Intl.NumberFormat('id-ID')
export const formatNumber = (value: number) => numberFormat.format(value)

/** The request's origin, the API's base URL on it, and the data version (null when no build is deployed). */
export async function siteOf(c: Context<Env>) {
  const origin = new URL(c.req.url).origin
  return { origin, base: `${origin}/api/v1`, version: await readJson<Version>(c.env, origin, 'version.json') }
}

export function SearchForm({ query = '', compact = false }: { query?: string; compact?: boolean }) {
  return <form class={compact ? 'search-form compact' : 'search-form'} action="/cari" method="get" role="search">
    <label class="visually-hidden" for="q">Nama wilayah</label>
    <input id="q" name="q" type="search" value={query} minlength={3} maxlength={100} required autocomplete="off"
      placeholder="Contoh: karang pilang, kota bandung" />
    <button class="button" type="submit">Cari</button>
  </form>
}

/** Pretty JSON for an example, its arrays cut to `keep` items so a page stays readable. */
export function exampleJson(value: unknown, keep = 2): string {
  const cut = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.slice(0, keep).map(cut)
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, cut(inner)]))
    return item
  }
  return JSON.stringify(cut(value), null, 2)
}

/**
 * Whether a version is the first with area and population: it has `stats` and the version before it has none (entries
 * from before `stats.json`). Its regions got their figures then; nothing about them changed.
 */
export const firstStats = (stats: unknown, before: { stats?: unknown } | null | undefined) =>
  stats !== undefined && before != null && before.stats === undefined

/** "1 wilayah baru, 2 berganti nama" for a changelog summary, or a line saying why there is no list. `newStats`: see `firstStats`. */
export function changeCounts({ previous, changes }: Pick<ChangeSummary, 'previous' | 'changes'>, newStats: boolean) {
  if (!previous) return 'Versi pertama yang diterbitkan.'
  const parts = ([['added', 'wilayah baru'], ['removed', 'wilayah dihapus'], ['renamed', 'berganti nama'], ['postal', 'berganti kode pos'],
    ['stats', newStats ? 'provinsi dan kabupaten/kota kini punya data luas dan penduduk' : 'berganti luas atau penduduk']] as const)
    .filter(([key]) => changes[key]).map(([key, label]) => `${formatNumber(changes[key]!)} ${label}`)
  return parts.length ? `${parts.join(', ')}.` : 'Tidak ada wilayah, nama, kode pos, luas, atau penduduk yang berubah.'
}

export function NoData() {
  return <p class="notice">Data wilayah belum tersedia di server ini. Jalankan <code>bun run wilayah:build</code> lalu deploy.</p>
}
