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
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’`.]/g, '').split(/[^a-z0-9]+/).filter(Boolean)

/** The search shard of one word: its first three letters, or the whole word when shorter. */
export const shardOf = (word: string): string => word.slice(0, 3)
