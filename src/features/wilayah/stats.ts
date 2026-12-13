// Area and population per provinsi and kabupaten/kota (docs/wilayah/SPEC.md, "Area and population"): joins
// cahyadsn's `wilayah_luas.sql` and `wilayah_penduduk.sql` to our regions, repairs the area file's codes that lost a
// trailing zero (`11.1` for `11.10`), and refuses figures that do not add up. Pure: used by generate.ts.
import { levelOf, parentOf, wordsOf } from './contract'
import type { AreaRow, PopulationRow, SourceFile } from './parse'

export type Population = { male: number; female: number; total: number }
/** One row of `stats.json`: null where the source has no figure for that region. */
export type StatsRow = [code: string, name: string, area_km2: number | null, male: number | null, female: number | null, total: number | null]
export type Stats = {
  rows: StatsRow[]
  indonesia: { area_km2: number | null; population: Population | null }
  /** Repairs made and regions left without figures: printed by the build, not errors. */
  notes: string[]
}

/** Area sums may differ from their parts by rounding in the source (three decimals). */
const AREA_TOLERANCE = 0.01
const round3 = (value: number) => Math.round(value * 1000) / 1000

/** A code's digits without trailing zeros: `11.10` and `11.1` agree, `31` and `31.0` too. */
const digitsOf = (code: string) => code.replace(/\D/g, '').replace(/0+$/, '')
/** A name as words, `Kab` read as `Kabupaten`. */
const nameKey = (name: string) => wordsOf(name).map(word => (word === 'kab' ? 'kabupaten' : word)).join(' ')

/**
 * Figures for every provinsi and kabupaten/kota in `names` (sorted codes). `problem` receives each refused row or
 * sum, in Indonesian; the caller throws when there is any.
 */
export function statsOf(names: Map<string, string>, areas: SourceFile<AreaRow>, population: SourceFile<PopulationRow>,
  problem: (line: string) => void): Stats {
  const notes: string[] = []
  const regions = [...names.keys()].filter(code => levelOf(code) === 'province' || levelOf(code) === 'regency').sort()
  const known = new Set(regions)

  /** Our code for a source row: itself, or the one region whose name and digits agree with it. */
  const resolve = (file: string, code: string, name: string): string | null => {
    if (known.has(code)) return code
    const matches = regions.filter(ours => digitsOf(ours) === digitsOf(code) && nameKey(names.get(ours)!) === nameKey(name))
    if (matches.length === 1) {
      notes.push(`${file}: kode ${code} (${name}) dibaca sebagai ${matches[0]}.`)
      return matches[0]!
    }
    problem(`${file}: kode ${code} (${name}) bukan provinsi atau kabupaten/kota yang dikenal.`)
    return null
  }

  const area = new Map<string, number>()
  for (const [raw, name, value] of areas.rows) {
    const code = resolve('wilayah_luas', raw, name)
    if (code === null) continue
    if (area.has(code)) { problem(`wilayah_luas: ${code} muncul dua kali.`); continue }
    area.set(code, value)
  }

  const people = new Map<string, Population>()
  let indonesia: Population | null = null
  for (const [raw, name, male, female, total] of population.rows) {
    if (male + female !== total) { problem(`wilayah_penduduk: ${raw} pria + wanita (${male + female}) bukan total (${total}).`); continue }
    if (raw === '0') { indonesia = { male, female, total }; continue }
    const code = resolve('wilayah_penduduk', raw, name)
    if (code === null) continue
    if (people.has(code)) { problem(`wilayah_penduduk: ${code} muncul dua kali.`); continue }
    people.set(code, { male, female, total })
  }

  // A provinsi is the sum of its kabupaten/kota, when every one of them has the figure.
  const provinces = regions.filter(code => levelOf(code) === 'province')
  for (const province of provinces) {
    const children = regions.filter(code => parentOf(code) === province)
    if (area.has(province) && children.every(code => area.has(code))) {
      const sum = children.reduce((total, code) => total + area.get(code)!, 0)
      if (Math.abs(sum - area.get(province)!) > AREA_TOLERANCE) {
        problem(`wilayah_luas: ${province} ${area.get(province)} km², jumlah kabupaten/kotanya ${round3(sum)} km².`)
      }
    }
    if (people.has(province) && children.every(code => people.has(code))) {
      const sum = children.reduce((total, code) => total + people.get(code)!.total, 0)
      if (sum !== people.get(province)!.total) problem(`wilayah_penduduk: ${province} ${people.get(province)!.total} jiwa, jumlah kabupaten/kotanya ${sum}.`)
    }
  }
  const allProvinces = <T>(figures: Map<string, T>) => provinces.every(code => figures.has(code))
  if (indonesia && allProvinces(people)) {
    const sum = provinces.reduce((total, code) => total + people.get(code)!.total, 0)
    if (sum !== indonesia.total) problem(`wilayah_penduduk: Indonesia ${indonesia.total} jiwa, jumlah provinsinya ${sum}.`)
  }
  if (!indonesia && allProvinces(people)) {
    const sum = (key: keyof Population) => provinces.reduce((total, code) => total + people.get(code)![key], 0)
    indonesia = { male: sum('male'), female: sum('female'), total: sum('total') }
  }

  const missing = regions.filter(code => !area.has(code) || !people.has(code))
  if (missing.length) notes.push(`Tanpa luas atau penduduk: ${missing.join(', ')}.`)
  return {
    rows: regions.map(code => {
      const count = people.get(code)
      return [code, names.get(code)!, area.get(code) ?? null, count?.male ?? null, count?.female ?? null, count?.total ?? null]
    }),
    indonesia: {
      area_km2: allProvinces(area) ? round3(provinces.reduce((total, code) => total + area.get(code)!, 0)) : null,
      population: indonesia,
    },
    notes,
  }
}
