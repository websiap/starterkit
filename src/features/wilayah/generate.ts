// Turns the parsed source files into every file of the static API (docs/wilayah/SPEC.md, "Files"): a map from a path
// under public/api/v1 to its content. Pure and deterministic (input order does not matter, no clock), so a rebuild
// from the same sources gives byte-identical files. Refuses inconsistent data with every problem it found.
import { CODE, POSTAL_CODE, ancestorsOf, levelOf, parentOf, shardOf, wordsKey, wordsOf, type Level } from './contract'
import type { AreaRow, PopulationRow, SourceFile } from './parse'
import { statsOf } from './stats'

export type GenerateInput = {
  regions: SourceFile<[code: string, name: string]>
  postal: SourceFile<[code: string, postal: string]>
  /** Area (km²) and population per provinsi and kabupaten/kota, from the `wilayah` repository too. */
  areas: SourceFile<AreaRow>
  population: SourceFile<PopulationRow>
  sources: Record<'wilayah' | 'wilayah_kodepos', { repository: string; commit: string }>
  licenses: Record<'wilayah' | 'wilayah_kodepos', string>
}

export type Counts = Record<Level, number> & { postal_codes: number }

/** `notes`: what the build should print that is not an error (codes repaired, regions without figures). */
export type Generated = { files: Map<string, string>; version: string; counts: Counts; notes: string[] }

/** Data the build refuses. `problems` are Indonesian lines, at most `MAX_PROBLEMS` of them. */
export class DataError extends Error {
  constructor(readonly problems: string[], readonly total: number) {
    super(`Data wilayah tidak konsisten (${total} masalah):\n${problems.map(line => `- ${line}`).join('\n')}`)
  }
}

const MAX_PROBLEMS = 50
const MAX_NAME = 100

/** Search shards of a name: one per distinct word (SPEC, "Search"). */
export const searchKeys = (name: string): string[] => [...new Set(wordsOf(name).map(shardOf))]

export function generate(input: GenerateInput): Generated {
  const problems: string[] = []
  let total = 0
  const problem = (line: string) => { total++; if (problems.length < MAX_PROBLEMS) problems.push(line) }

  // Regions: valid, unique, each with its parent.
  const names = new Map<string, string>()
  for (const [code, raw] of input.regions.rows) {
    const name = raw.replace(/\s+/g, ' ').trim()
    if (!CODE.test(code)) { problem(`${code}: bentuk kode tidak dikenal.`); continue }
    if (names.has(code)) { problem(`${code}: kode muncul dua kali.`); continue }
    if (!name || name.length > MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) { problem(`${code}: nama kosong atau terlalu panjang.`); continue }
    names.set(code, name)
  }
  for (const code of names.keys()) {
    const parent = parentOf(code)
    if (parent && !names.has(parent)) problem(`${code}: induk ${parent} tidak ada.`)
  }

  // Postal codes: one per desa, every desa covered.
  const postalOf = new Map<string, string>()
  for (const [code, postal] of input.postal.rows) {
    if (!names.has(code) || levelOf(code) !== 'village') { problem(`${code}: kode pos untuk desa yang tidak ada.`); continue }
    if (!POSTAL_CODE.test(postal)) { problem(`${code}: kode pos ${postal} tidak valid.`); continue }
    if (postalOf.has(code)) { problem(`${code}: kode pos muncul dua kali.`); continue }
    postalOf.set(code, postal)
  }
  for (const code of names.keys()) {
    if (levelOf(code) === 'village' && !postalOf.has(code)) problem(`${code}: desa tanpa kode pos.`)
  }
  if (total) throw new DataError(problems, total)
  const stats = statsOf(names, input.areas, input.population, problem)
  if (total) throw new DataError(problems, total)

  // Everything below works on sorted codes; fixed-width segments make string order the code order.
  const codes = [...names.keys()].sort()
  const children = new Map<string, string[]>([['', []]])
  for (const code of codes) {
    children.set(code, [])
    children.get(parentOf(code) ?? '')!.push(code)
  }
  const ofLevel = (level: Level) => codes.filter(code => levelOf(code) === level)
  const districtPostal = (district: string) =>
    [...new Set(children.get(district)!.map(village => postalOf.get(village)!))].sort()

  const counts: Counts = {
    province: ofLevel('province').length,
    regency: ofLevel('regency').length,
    district: ofLevel('district').length,
    village: ofLevel('village').length,
    postal_codes: new Set(postalOf.values()).size,
  }
  const version = `${(input.regions.meta.lastEdit ?? '').replace(/\D/g, '').slice(0, 8).padEnd(8, '0')}-${fingerprint(codes, names, postalOf, stats.rows)}`
  const note = input.regions.meta.note ?? ''
  const source = /Kepmendagri.*/i.exec(note)?.[0] ?? note
  // The area file's note names the code list first and BIG second; the population file's only the Kepmendagri.
  const areaNote = input.areas.meta.note ?? ''
  const populationNote = input.population.meta.note ?? ''
  const statsSources = {
    area: /Badan Informasi Geospasial.*/i.exec(areaNote)?.[0] ?? areaNote,
    population: /Kepmendagri.*/i.exec(populationNote)?.[0] ?? populationNote,
  }
  const attribution = `Data: ${input.sources.wilayah.repository} ${copyrightOf(input.licenses.wilayah)} dan `
    + `${input.sources.wilayah_kodepos.repository} ${copyrightOf(input.licenses.wilayah_kodepos)}, lisensi MIT.`

  const files = new Map<string, string>()
  const put = (path: string, value: unknown) => files.set(path, JSON.stringify(value) + '\n')
  const parents = (code: string) => ancestorsOf(code).concat(code).map(c => ({ code: c, name: names.get(c)!, level: levelOf(c) }))
  const list = (parent: string, item: (code: string) => Record<string, unknown>) => ({
    data: children.get(parent)!.map(code => ({ code, name: names.get(code)!, ...item(code) })),
    meta: { version, parents: parent ? parents(parent) : [] },
  })

  put('version.json', {
    version,
    source,
    source_edited: { wilayah: input.regions.meta.lastEdit, wilayah_kodepos: input.postal.meta.lastEdit },
    source_commits: {
      wilayah: `${input.sources.wilayah.repository}@${input.sources.wilayah.commit}`,
      wilayah_kodepos: `${input.sources.wilayah_kodepos.repository}@${input.sources.wilayah_kodepos.commit}`,
    },
    counts,
    attribution,
  })
  put('provinces.json', list('', () => ({})))
  for (const code of ofLevel('province')) put(`regencies/${code}.json`, list(code, () => ({})))
  for (const code of ofLevel('regency')) put(`districts/${code}.json`, list(code, district => ({ postal_codes: districtPostal(district) })))
  for (const code of ofLevel('district')) put(`villages/${code}.json`, list(code, village => ({ postal_code: postalOf.get(village)! })))

  put('export/districts.json', {
    version,
    source,
    attribution,
    provinces: ofLevel('province').map(code => [code, names.get(code)]),
    regencies: ofLevel('regency').map(code => [code, names.get(code)]),
    districts: ofLevel('district').map(code => [code, names.get(code), districtPostal(code)]),
  })
  // The village-level export, one file per provinsi (SPEC, "Files"): pairs with export/districts.json for the levels above.
  const villagesOf = new Map<string, [string, string, string][]>()
  for (const code of ofLevel('village')) {
    const province = code.slice(0, 2)
    if (!villagesOf.has(province)) villagesOf.set(province, [])
    villagesOf.get(province)!.push([code, names.get(code)!, postalOf.get(code)!])
  }
  for (const code of ofLevel('province')) {
    put(`export/villages/${code}.json`, { version, source, attribution, province: [code, names.get(code)], villages: villagesOf.get(code) ?? [] })
  }
  // Area and population per provinsi and kabupaten/kota (SPEC, "Area and population").
  put('stats.json', {
    version,
    sources: statsSources,
    source_edited: { area: input.areas.meta.lastEdit, population: input.population.meta.lastEdit },
    attribution,
    indonesia: stats.indonesia,
    data: stats.rows,
  })

  put('_index/names.json', Object.fromEntries(codes.filter(code => levelOf(code) !== 'village').map(code => [code, names.get(code)])))
  const shards = new Map<string, [string, string][]>()
  for (const code of codes) {
    for (const key of searchKeys(names.get(code)!)) {
      if (!shards.has(key)) shards.set(key, [])
      shards.get(key)!.push([code, names.get(code)!])
    }
  }
  for (const key of [...shards.keys()].sort()) put(`_index/search/${key}.json`, shards.get(key))
  // The typo dictionary (SPEC, "Search"): every word of every name with the number of regions using it, in one file
  // per first letter and length, so a correction reads only the few files near the typed word.
  const wordCounts = new Map<string, number>()
  for (const code of codes) for (const word of new Set(wordsOf(names.get(code)!))) wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1)
  const dictionary = new Map<string, [string, number][]>()
  for (const [word, count] of wordCounts) {
    const key = wordsKey(word)
    if (!dictionary.has(key)) dictionary.set(key, [])
    dictionary.get(key)!.push([word, count])
  }
  for (const key of [...dictionary.keys()].sort()) {
    put(`_index/words/${key}.json`, dictionary.get(key)!.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  }
  const byPostal = new Map<string, string[]>()
  for (const code of codes) {
    const postal = postalOf.get(code)
    if (!postal) continue
    if (!byPostal.has(postal)) byPostal.set(postal, [])
    byPostal.get(postal)!.push(code)
  }
  const postalShards = new Map<string, [string, string[]][]>()
  for (const postal of [...byPostal.keys()].sort()) {
    const key = postal.slice(0, 3)
    if (!postalShards.has(key)) postalShards.set(key, [])
    postalShards.get(key)!.push([postal, byPostal.get(postal)!])
  }
  for (const [key, entries] of postalShards) put(`_index/postal/${key}.json`, Object.fromEntries(entries))

  files.set('LICENSE-DATA.txt', licenseNotice(input, note, statsSources))
  return { files: new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))), version, counts, notes: stats.notes }
}

/** `© 2017-2025 Cahya DSN` from a license's `Copyright (c) 2017-2025 Cahya DSN` line. */
function copyrightOf(license: string) {
  const holder = /Copyright\s+\(c\)\s+(.+)/i.exec(license)?.[1]?.trim()
  return holder ? `© ${holder}` : ''
}

/**
 * FNV-1a (32 bits) over the sorted data: changes when any code, name, postal code, area, or population does. Not a
 * security hash.
 */
function fingerprint(codes: string[], names: Map<string, string>, postal: Map<string, string>, stats: unknown[][]) {
  let hash = 0x811c9dc5
  const lines = codes.map(code => `${code}\t${names.get(code)}\t${postal.get(code) ?? ''}\n`)
    .concat(stats.map(row => `${row.join('\t')}\n`))
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      hash ^= line.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
  }
  return hash.toString(16).padStart(8, '0')
}

function licenseNotice(input: GenerateInput, note: string, stats: { area: string; population: string }) {
  const source = (key: 'wilayah' | 'wilayah_kodepos') =>
    `- ${input.sources[key].repository}: https://github.com/${input.sources[key].repository}/tree/${input.sources[key].commit}`
  return [
    'Data wilayah administrasi dan kode pos di /api/v1 dibuat dari:',
    '',
    source('wilayah'),
    source('wilayah_kodepos'),
    '',
    `Sumber data: ${note}`,
    `Luas wilayah: ${stats.area}`,
    `Jumlah penduduk: ${stats.population}`,
    '',
    `== ${input.sources.wilayah.repository} ==`,
    '',
    input.licenses.wilayah.trim(),
    '',
    `== ${input.sources.wilayah_kodepos.repository} ==`,
    '',
    input.licenses.wilayah_kodepos.trim(),
    '',
  ].join('\n')
}
