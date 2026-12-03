// Search helpers shared by posts and the help center. The FTS5 tables use the trigram tokenizer, which matches only
// terms of 3 characters or more; a shorter query falls back to `LIKE` on titles.

/**
 * The FTS5 query for what someone typed: each word of 3 or more characters quoted, so FTS5 operators typed by people
 * mean nothing. `any`: one word is enough (similar posts, a second try for help). Null when no word is long enough.
 */
export function ftsQuery(input: string, any = false): string | null {
  const words = [...new Set((input.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length >= 3))].slice(0, 8)
  return words.length ? words.map(word => `"${word}"`).join(any ? ' OR ' : ' ') : null
}

/** A `LIKE` pattern (with `ESCAPE '\'`) that finds `input` anywhere. */
export const likePattern = (input: string) => `%${input.trim().replace(/[\\%_]/g, char => `\\${char}`)}%`
