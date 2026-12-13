// Word-range excerpt helpers for Arabic (waqf-aware) and Indonesian translation (clause-aware).
// Prevents free typing while warning if a manual excerpt starts or ends mid-clause.

const WAQF_MARKS = /[\u06D6-\u06DC]/ // ۖ ۗ ۘ ۙ ۚ ۛ ۜ
const SENTENCE_END = /[.!?;:»”"')]$/
const CLAUSE_END = /[,.;:!?—–-]$/

export type WordRange = {
  start: number
  end: number
}

export type ExcerptCheck = {
  midStart: boolean
  midEnd: boolean
  warning: string | null
}

export function normalizeWordRange(start: number, end: number, length: number): WordRange | null {
  if (length <= 0) return null
  const lo = Math.max(0, Math.min(length - 1, Math.min(start, end)))
  const hi = Math.max(0, Math.min(length - 1, Math.max(start, end)))
  return { start: lo, end: hi }
}

/**
 * Checks if an Arabic word excerpt starts or stops mid-clause (i.e., not at verse start/end or waqf mark).
 * `words` are Uthmani words (without end-of-verse markers, or with `isEnd` flags).
 */
export function checkArabicExcerpt(
  words: ReadonlyArray<{ uthmani: string; isEnd?: boolean }>,
  range: WordRange | null,
): ExcerptCheck {
  if (!range || words.length === 0) return { midStart: false, midEnd: false, warning: null }
  const { start, end } = range
  const midStart = start > 0 && !words[start - 1].isEnd && !WAQF_MARKS.test(words[start - 1].uthmani)
  const midEnd = end < words.length - 1 && !words[end].isEnd && !WAQF_MARKS.test(words[end].uthmani)
  if (!midStart && !midEnd) return { midStart: false, midEnd: false, warning: null }
  return {
    midStart,
    midEnd,
    warning: 'Kutipan Arab dimulai atau berhenti di tengah kalimat (bukan tanda waqaf). Pastikan maknanya tetap utuh.',
  }
}

export function checkTranslationExcerpt(words: readonly string[], range: WordRange | null): ExcerptCheck {
  if (!range || words.length === 0) return { midStart: false, midEnd: false, warning: null }
  const { start, end } = range
  const midStart = start > 0 && !SENTENCE_END.test(words[start - 1])
  const midEnd = end < words.length - 1 && !CLAUSE_END.test(words[end])
  if (!midStart && !midEnd) return { midStart: false, midEnd: false, warning: null }
  return {
    midStart,
    midEnd,
    warning: 'Kutipan terjemahan dimulai atau berhenti di tengah kalimat. Pastikan konteksnya tidak berubah.',
  }
}
