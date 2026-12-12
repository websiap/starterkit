// The answers of the Worker endpoints (docs/wilayah/SPEC.md, "Worker endpoints"), computed from the static files. Each
// takes a reader (files.ts) and reads a few small files: no file system, no database, no Hono.
import { LEVELS, ancestorsOf, levelOf, parentOf, shardOf, wordsOf, type Level, type SearchQuery } from './contract'
import type { Read } from './files'

type Item = { code: string; name: string; postal_codes?: string[]; postal_code?: string }
type Parent = { code: string; name: string; level: Level }
type ListFile = { data: Item[]; meta: { parents: Parent[] } }
type Names = Record<string, string>

/** Data files are missing (no build deployed): the endpoints answer 503. */
export class NoData extends Error {}

const need = async <T>(read: Read, path: string): Promise<T> => {
  const value = await read<T>(path)
  if (value === null) throw new NoData(path)
  return value
}

/** `Karang Pilang, Kota Surabaya, Jawa Timur`: the region, then its parents up to the provinsi. */
const pathOf = (code: string, name: string, names: Names) =>
  [name, ...ancestorsOf(code).reverse().map(ancestor => names[ancestor])].join(', ')

/** The list file that holds a code: its parent's children. */
function listPathOf(code: string) {
  const parent = parentOf(code)
  if (!parent) return 'provinces.json'
  return `${{ regency: 'regencies', district: 'districts', village: 'villages' }[levelOf(code) as Exclude<Level, 'province'>]}/${parent}.json`
}

export async function regionDetail(read: Read, code: string) {
  // Its parent's list file is missing when the parent does not exist: an unknown code, not missing data.
  const list = await read<ListFile>(listPathOf(code))
  const item = list?.data.find(entry => entry.code === code)
  if (!list || !item) {
    await need(read, 'version.json')
    return null
  }
  const parents = list.meta.parents
  const postal = item.postal_codes ?? (item.postal_code ? [item.postal_code] : null)
  return {
    code,
    name: item.name,
    level: levelOf(code),
    parents,
    path: [item.name, ...parents.map(parent => parent.name).reverse()].join(', '),
    ...(postal ? { postal_codes: postal } : {}),
  }
}

export async function postalLookup(read: Read, postal: string) {
  const shard = await read<Record<string, string[]>>(`_index/postal/${postal.slice(0, 3)}.json`)
  const villages = shard?.[postal]
  if (!villages) {
    await need(read, 'version.json')
    return null
  }
  const names = await need<Names>(read, '_index/names.json')
  const districts = [...new Set(villages.map(code => parentOf(code)!))]
  return {
    postal_code: postal,
    districts: await Promise.all(districts.map(async district => {
      const list = await need<ListFile>(read, `villages/${district}.json`)
      const wanted = new Set(villages.filter(code => code.startsWith(`${district}.`)))
      return {
        code: district,
        name: names[district],
        path: pathOf(district, names[district], names),
        villages: list.data.filter(item => wanted.has(item.code)).map(({ code, name }) => ({ code, name })),
      }
    })),
  }
}

/** The shards a query reads: one per distinct word, longest words first, at most four. */
const MAX_SHARDS = 4

/** A name's words without the level words that open it (`kota bandung` → `bandung`), for the exact-name rank. */
const LEVEL_WORDS = [['kota', 'administrasi'], ['kabupaten', 'administrasi'], ['kabupaten'], ['kab'], ['kota'], ['provinsi']]
const bareName = (words: string[]) => {
  const opening = LEVEL_WORDS.find(level => level.length < words.length && level.every((word, i) => words[i] === word))
  return (opening ? words.slice(opening.length) : words).join(' ')
}

const PLAIN = /^[A-Za-z0-9 ]*$/

/** A region word matches a query word: as a prefix for a word of three letters or more, whole for a shorter one. */
const matches = (regionWord: string, queryWord: string) =>
  queryWord.length >= 3 ? regionWord.startsWith(queryWord) : regionWord === queryWord

export async function search(read: Read, query: SearchQuery) {
  const keys = [...new Set([...query.words].sort((a, b) => b.length - a.length).map(shardOf))].slice(0, MAX_SHARDS)
  const shards = await Promise.all(keys.map(key => read<[string, string][]>(`_index/search/${key}.json`)))
  const names = await need<Names>(read, '_index/names.json')
  const exact = query.words.join(' ')

  const hits = new Map<string, { code: string; name: string; level: Level; path: string; rank: number[] }>()
  for (const [code, name] of shards.flatMap(shard => shard ?? [])) {
    if (hits.has(code)) continue
    const level = levelOf(code)
    if (query.levels && !query.levels.includes(level)) continue
    // Cheap first test: a plain name that does not contain any query word cannot match. Names with apostrophes, dots,
    // or other characters that normalizing removes go to the full test.
    if (PLAIN.test(name)) {
      const lower = name.toLowerCase()
      if (!query.words.some(word => lower.includes(word))) continue
    }
    const own = wordsOf(name)
    // Every query word starts a word of the path (the region's own name or a parent's); at least one is in the own name.
    const parentWords = ancestorsOf(code).flatMap(ancestor => wordsOf(names[ancestor] ?? ''))
    const inOwn = query.words.filter(word => own.some(regionWord => matches(regionWord, word))).length
    if (!inOwn) continue
    if (!query.words.every(word => own.some(w => w.startsWith(word)) || parentWords.some(w => w.startsWith(word)))) continue
    const path = pathOf(code, name, names)
    hits.set(code, {
      code, name, level, path,
      // Smaller sorts first: more words in the own name, an exact name, a higher level, a shorter path.
      rank: [query.words.length - inOwn, own.join(' ') === exact || bareName(own) === exact ? 0 : 1, LEVELS.indexOf(level), path.length],
    })
  }
  const ranked = [...hits.values()].sort((a, b) => {
    for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i]
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0
  })
  return { query: query.text, data: ranked.slice(0, query.limit).map(({ rank: _rank, ...hit }) => hit) }
}
