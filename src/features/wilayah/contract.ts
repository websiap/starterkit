// Shapes shared by the build (generate.ts) and the Worker endpoints: levels, code shapes, and the name normalization
// that search keys and search queries must agree on. Pure; safe anywhere.

export const LEVELS = ['province', 'regency', 'district', 'village'] as const
export type Level = (typeof LEVELS)[number]

/** `35`, `35.78`, `35.78.01`, `35.78.01.1001`. */
export const CODE = /^\d{2}(?:\.\d{2}(?:\.\d{2}(?:\.\d{4})?)?)?$/
export const POSTAL_CODE = /^\d{5}$/

/** The level of a well-formed code (CODE), from its number of segments. */
export const levelOf = (code: string): Level => LEVELS[code.split('.').length - 1]

/** The parent of a code, or null for a provinsi. */
export const parentOf = (code: string): string | null => {
  const cut = code.lastIndexOf('.')
  return cut === -1 ? null : code.slice(0, cut)
}

/** Every ancestor of a code, provinsi first. */
export const ancestorsOf = (code: string): string[] => {
  const parts = code.split('.')
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('.'))
}

/**
 * The words of a name or a query: accents dropped, lower case, apostrophes and dots removed (`Ba'u` → `bau`,
 * `Kab.` → `kab`), every other non-alphanumeric character a separator.
 */
export const wordsOf = (text: string): string[] =>
  // Nearly every name is ASCII: skip the Unicode decomposition for those (search runs this on thousands of names).
  (/^[\x00-\x7f]*$/.test(text) ? text : text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).toLowerCase()
    .replace(/['\u2019`.]/g, '').split(/[^a-z0-9]+/).filter(Boolean)

/** The typo dictionary file of one word (`_index/words/{key}.json`): its first letter and its length. */
export const wordsKey = (word: string) => `${word[0]}${word.length}`

/** The search shard of one word: its first three letters, or the whole word when shorter. */
export const shardOf = (word: string): string => word.slice(0, 3)

export const MAX_QUERY = 100
export const MAX_LIMIT = 50
export const DEFAULT_LIMIT = 10

export type SearchQuery = { text: string; words: string[]; levels: Level[] | null; limit: number }

/** The parameters of `GET /api/v1/search`, or the Indonesian reason they are refused. */
export function parseSearchQuery(params: URLSearchParams): SearchQuery | { error: string } {
  const raw = params.get('q') ?? ''
  if (raw.length > MAX_QUERY) return { error: `Kata kunci paling panjang ${MAX_QUERY} karakter.` }
  const words = wordsOf(raw)
  if (words.join('').length < 3) return { error: 'Kata kunci minimal 3 huruf.' }
  let levels: Level[] | null = null
  const level = params.get('level')
  if (level) {
    const names = level.split(',').map(name => name.trim())
    if (!names.every(name => (LEVELS as readonly string[]).includes(name))) {
      return { error: `level harus salah satu dari ${LEVELS.join(', ')}.` }
    }
    levels = names as Level[]
  }
  const limitText = params.get('limit')
  const limit = limitText === null ? DEFAULT_LIMIT : Number(limitText)
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return { error: `limit harus 1 sampai ${MAX_LIMIT}.` }
  return { text: words.join(' '), words, levels, limit }
}
