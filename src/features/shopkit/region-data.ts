// Region data from the wilayah app's export (`/api/v1/export/districts.json`): provinces, regencies, and kecamatan
// with their postal codes, as arrays. Pure: the server parses a download with it, and the pages share the types.
// A code's parent is the code without its last segment (35.78.01 → 35.78 → 35).

export type RegionLevel = 1 | 2 | 3
export type Region = { code: string; level: RegionLevel; name: string; parent: string | null; label: string; search: string }
export type RegionExport = { version: string; source: string; attribution: string; regions: Region[]; postalCodes: [string, string][] }

/** A region found by search, at any level. */
export type RegionHit = { code: string; level: RegionLevel; label: string }

/** One kecamatan as the address picker shows it. */
export type District = { code: string; name: string; label: string; postalCodes: string[] }

export type RegionStatus = {
  source: string
  version: string | null
  dataSource: string | null
  attribution: string | null
  syncedAt: number | null
  checkedAt: number | null
  counts: { provinces: number; regencies: number; districts: number; postalCodes: number }
}

/** The wilayah app this store reads by default. Admins may point it at another copy. */
export const DEFAULT_REGION_SOURCE = 'https://wilayah.websiap.my.id'
export const REGION_SEARCH_MIN = 3

export const parentOf = (code: string) => (code.includes('.') ? code.slice(0, code.lastIndexOf('.')) : null)

/** Lowercase, without accents and punctuation, single spaces: "Kota Bau-Bau" → "kota bau bau". */
export function searchText(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

const CODE = [/^\d{2}$/, /^\d{2}\.\d{2}$/, /^\d{2}\.\d{2}\.\d{2}$/]
const LEVEL_NAMES = ['Provinsi', 'Kabupaten/kota', 'Kecamatan']
const PARENT_NAMES = ['', 'provinsi', 'kabupaten/kota']
const LIMIT = 20_000

const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null)

/** Checks the whole file before anything is replaced: shapes, code formats, parents, and postal codes. */
export function parseRegionExport(value: unknown): RegionExport | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Berkas bukan ekspor data wilayah.' }
  const data = value as Record<string, unknown>
  const version = text(data.version, 100)
  if (!version) return { error: 'Ekspor tidak punya versi.' }
  const source = text(data.source, 300) ?? ''
  const attribution = text(data.attribution, 1000) ?? ''

  const regions: Region[] = []
  const postalCodes: [string, string][] = []
  const byCode = new Map<string, Region>()
  const lists = [data.provinces, data.regencies, data.districts]
  for (const [i, list] of lists.entries()) {
    const level = (i + 1) as RegionLevel
    if (!Array.isArray(list) || list.length === 0 || list.length > LIMIT) return { error: `Daftar ${LEVEL_NAMES[i]!.toLowerCase()} kosong atau tidak valid.` }
    for (const row of list) {
      const code = Array.isArray(row) && typeof row[0] === 'string' ? row[0] : null
      const name = Array.isArray(row) ? text(row[1], 120) : null
      if (!code || !CODE[i]!.test(code) || !name) return { error: `${LEVEL_NAMES[i]} ${code ?? '?'} tidak valid.` }
      if (byCode.has(code)) return { error: `Kode ${code} muncul dua kali.` }
      const parentCode = parentOf(code)
      const parent = parentCode ? byCode.get(parentCode) : undefined
      if (parentCode && !parent) return { error: `${LEVEL_NAMES[i]} ${code} tidak punya ${PARENT_NAMES[i]}.` }
      const label = parent ? `${name}, ${parent.label}` : name
      const region: Region = { code, level, name, parent: parentCode, label, search: searchText(label) }
      byCode.set(code, region)
      regions.push(region)
      if (level === 3) {
        const codes = (row as unknown[])[2]
        if (!Array.isArray(codes) || codes.length > 50 || !codes.every((c) => typeof c === 'string' && /^\d{5}$/.test(c))) {
          return { error: `Kode pos kecamatan ${code} tidak valid.` }
        }
        for (const postal of new Set(codes as string[])) postalCodes.push([code, postal])
      }
    }
  }
  return { version, source, attribution, regions, postalCodes }
}
