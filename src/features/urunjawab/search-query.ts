// What someone typed, as a query for `uj_search` (copied from `usecase/feedback`, search.ts). The trigram tokenizer
// matches only terms of 3 characters or more; shorter ones are looked for in titles with LIKE.

export const wordsOf = (input: string) => [...new Set(input.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 8)
/** Each word quoted, so FTS5 operators typed by people mean nothing. `any`: one word is enough. */
export const ftsQuery = (words: string[], any = false) => words.map(word => `"${word}"`).join(any ? ' OR ' : ' ')
/** A `LIKE` pattern (with `ESCAPE '\'`) that finds `input` anywhere. */
export const likePattern = (input: string) => `%${input.replace(/[\\%_]/g, char => `\\${char}`)}%`

// Words that say nothing about a question's subject, left out when looking for similar ones.
const COMMON = new Set(['yang', 'dan', 'dari', 'untuk', 'dengan', 'pada', 'saat', 'cara', 'bagaimana', 'kenapa', 'mengapa', 'apakah', 'adalah', 'bisa', 'tidak', 'saya', 'kami', 'atau', 'ini', 'itu', 'jika', 'kalau', 'agar', 'supaya', 'dalam', 'sudah', 'harus', 'ketika', 'what', 'how', 'the', 'and'])
export const subjectWords = (title: string) => wordsOf(title).filter(word => word.length >= 3 && !COMMON.has(word))
