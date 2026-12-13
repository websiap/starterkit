// The answers of the Worker endpoints (docs/wilayah/SPEC.md, "Worker endpoints"), computed from the static files. Each
// takes a reader (files.ts) and reads a few small files: no file system, no database, no Hono.
import { LEVELS, ancestorsOf, levelOf, parentOf, shardOf, wordsKey, wordsOf, type Level, type SearchQuery } from './contract'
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
  const level = levelOf(code)
  const postal = item.postal_codes ?? (item.postal_code ? [item.postal_code] : null)
  return {
    code,
    name: item.name,
    level,
    parents,
    path: [item.name, ...parents.map(parent => parent.name).reverse()].join(', '),
    ...(postal ? { postal_codes: postal } : {}),
    ...(level === 'province' || level === 'regency' ? await figuresOf(read, code) : {}),
  }
}

type StatsFile = { data: [code: string, name: string, area: number | null, male: number | null, female: number | null, total: number | null][] }

/** Area and population of a provinsi or kabupaten/kota from `stats.json`: only the figures it has (none in a build
 * from before the file existed). */
async function figuresOf(read: Read, code: string) {
  const row = (await read<StatsFile>('stats.json'))?.data.find(entry => entry[0] === code)
  if (!row) return {}
  const [, , area, male, female, total] = row
  return {
    ...(area !== null ? { area_km2: area } : {}),
    ...(male !== null && female !== null && total !== null ? { population: { male, female, total } } : {}),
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

async function find(read: Read, query: SearchQuery) {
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
  return ranked.slice(0, query.limit).map(({ rank: _rank, ...hit }) => hit)
}

/**
 * The search endpoint's answer. When the words find nothing, tries once more with each unknown word corrected
 * (`correct`), and says so in `corrected`.
 */
export async function search(read: Read, query: SearchQuery): Promise<{ query: string; corrected?: string; data: Awaited<ReturnType<typeof find>> }> {
  const data = await find(read, query)
  if (data.length) return { query: query.text, data }
  const words = await Promise.all(query.words.map(word => correct(read, word)))
  if (words.every((word, i) => word === query.words[i])) return { query: query.text, data }
  const fixed = await find(read, { ...query, words })
  return fixed.length ? { query: query.text, corrected: words.join(' '), data: fixed } : { query: query.text, data }
}

// Old Indonesian spellings (before 1972) and their current form, rewritten in one pass so `dj` becomes `j`, not `y`.
const OLD_SPELLINGS: Record<string, string> = { dj: 'j', tj: 'c', nj: 'ny', sj: 'sy', ch: 'kh', oe: 'u', j: 'y' }
const modernSpelling = (word: string) => word.replace(/dj|tj|nj|sj|ch|oe|j/g, old => OLD_SPELLINGS[old]!)
/** Edits a word of this length may be away from its correction: none under 4 letters, 1 up to 6, then 2. */
const editsFor = (length: number) => length < 4 ? 0 : length <= 6 ? 1 : 2

/**
 * The dictionary word a typed word most likely meant, or the word itself when it is known (it starts a word of some
 * region name) or nothing is close enough. Old spellings are rewritten first; then the closest word by
 * Damerau-Levenshtein distance with the same first letter, the most used one on a tie. Reads only the dictionary files
 * of that first letter and the lengths in reach.
 */
export async function correct(read: Read, typed: string): Promise<string> {
  const word = modernSpelling(typed)
  const edits = editsFor(word.length)
  if (!edits && word === typed) return typed
  // A known word stays, before any old spelling rule: `nj` is current spelling in "tanjung". A dictionary word is
  // known from one small file; a word that only starts one needs its search shard.
  const same = await read<[string, number][]>(`_index/words/${wordsKey(typed)}.json`)
  if (same?.some(([known]) => known === typed) || await isKnown(read, typed)) return typed
  // Candidates near the typed word and, when an old spelling rule changed it, near the rewritten one; the typed form
  // wins a tie ("tanjnug" is "tanjung", not "tanyung").
  const forms = word === typed ? [typed] : [typed, word]
  const files = new Set(forms.flatMap(form => {
    const reach = editsFor(form.length)
    return Array.from({ length: reach * 2 + 1 }, (_, i) => form.length - reach + i).filter(length => length > 0).map(length => `${form[0]}${length}`)
  }))
  const buckets = await Promise.all([...files].map(key => read<[string, number][]>(`_index/words/${key}.json`)))
  let best: { word: string; rank: [number, number, number] } | null = null
  for (const [candidate, count] of buckets.flatMap(bucket => bucket ?? [])) {
    for (const [index, form] of forms.entries()) {
      const reach = editsFor(form.length)
      if (lettersMissing(form, candidate, reach) > reach) continue
      const distance = editDistance(form, candidate, reach)
      if (distance > reach) continue
      // Smaller is better: distance, the typed form before the rewritten one, the more used word.
      const rank: [number, number, number] = [distance, index, -count]
      if (!best || (rankBefore(rank, best.rank) ?? candidate < best.word)) best = { word: candidate, rank }
    }
  }
  return best?.word ?? typed
}

/** Whether rank `a` sorts before `b` (true), after (false), or ties (undefined). */
function rankBefore(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!
  return undefined
}

/** Whether some region name has a word that starts with `word` (then it is a prefix, not a typo). */
async function isKnown(read: Read, word: string) {
  const shard = await read<[string, string][]>(`_index/search/${shardOf(word)}.json`)
  return (shard ?? []).some(([, name]) => (!PLAIN.test(name) || name.toLowerCase().includes(word)) && wordsOf(name).some(own => own.startsWith(word)))
}

const letterCounts = new Int16Array(128)
/**
 * How many letters of `candidate` the typed word lacks (counted with repeats), stopping past `limit`. An edit changes
 * this by at most one (a swap by none), so a candidate past `limit` cannot be within `limit` edits: a cheap test
 * before the distance.
 */
function lettersMissing(typed: string, candidate: string, limit: number) {
  for (let i = 0; i < typed.length; i++) letterCounts[typed.charCodeAt(i) & 127]!++
  let missing = 0
  for (let i = 0; i < candidate.length && missing <= limit; i++) {
    const code = candidate.charCodeAt(i) & 127
    if (letterCounts[code]! > 0) letterCounts[code]!--
    else missing++
  }
  for (let i = 0; i < typed.length; i++) letterCounts[typed.charCodeAt(i) & 127] = 0
  return missing
}

/** Damerau-Levenshtein distance (adjacent swaps count once), or `limit + 1` as soon as it must exceed `limit`. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous2: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      let value = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, previous2[j - 2]! + 1)
      row.push(value)
      if (value < rowMin) rowMin = value
    }
    if (rowMin > limit) return limit + 1
    previous2 = previous
    previous = row
  }
  return previous[b.length]!
}
