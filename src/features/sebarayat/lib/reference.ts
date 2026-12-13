export const MAX_IMAGE_VERSES = 10

export type SurahMeta = {
  n: number
  name: string
  arabic: string
  count: number
}

// Compact tuple stored in public/data/surah/{n}.json: [code_v2, page_number, text_uthmani, isEnd?]
export type VerseWordTuple = [string, number, string] | [string, number, string, 1]

export type VerseData = {
  a: number
  p: number
  u: string
  t: string
  w: VerseWordTuple[]
}

export type SurahData = {
  s: number
  name: string
  arabic: string
  verses: VerseData[]
}

export type VerseRange = {
  surah: number
  from: number
  to: number
  clamped?: 'surah' | 'ayah' | 'max'
}

export const SURAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53,
  89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12,
  12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26,
  30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
]

export function ayahCountOf(surah: number): number {
  return SURAH_COUNTS[surah - 1] ?? 0
}

export function clampRange(surah: number, from: number, to: number, maxVerses = MAX_IMAGE_VERSES): VerseRange {
  let clamped: VerseRange['clamped']
  let s = Math.trunc(surah)
  if (!Number.isFinite(s) || s < 1) {
    s = 1
    clamped = 'surah'
  } else if (s > 114) {
    s = 114
    clamped = 'surah'
  }

  const maxAyah = ayahCountOf(s)
  let f = Math.trunc(from)
  let t = Math.trunc(to)

  if (!Number.isFinite(f) || f < 1) {
    f = 1
    clamped ??= 'ayah'
  } else if (f > maxAyah) {
    f = maxAyah
    clamped ??= 'ayah'
  }

  if (!Number.isFinite(t) || t < f) {
    t = f
    clamped ??= 'ayah'
  } else if (t > maxAyah) {
    t = maxAyah
    clamped ??= 'ayah'
  }

  if (t - f + 1 > maxVerses) {
    t = f + maxVerses - 1
    clamped = 'max'
  }

  return clamped ? { surah: s, from: f, to: t, clamped } : { surah: s, from: f, to: t }
}

/**
 * Parses references like "2:255", "94:5-6", "94:5–6", "3:185".
 * Returns null if the string is not a valid surah:ayah format.
 */
export function parseReference(raw: string, maxVerses = MAX_IMAGE_VERSES): VerseRange | null {
  const m = raw.trim().match(/^(\d{1,3})\s*[:./-]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?$/)
  if (!m) return null
  const surah = Number(m[1])
  const from = Number(m[2])
  const to = m[3] ? Number(m[3]) : from
  return clampRange(surah, from, to, maxVerses)
}

export function formatAyahParam(from: number, to: number): string {
  return from === to ? String(from) : `${from}-${to}`
}

export function formatReferenceLabel(surahName: string, surah: number, from: number, to: number): string {
  const ayahPart = from === to ? String(from) : `${from}–${to}`
  return `QS. ${surahName} ${surah}: ${ayahPart}`
}

export function parseQueryReference(search: string, fallback: VerseRange = { surah: 3, from: 185, to: 185 }): VerseRange {
  const params = new URLSearchParams(search)
  const s = params.get('s')
  const a = params.get('a')
  if (!s) return fallback
  const surah = Number(s)
  if (!Number.isFinite(surah)) return fallback
  if (!a) return clampRange(surah, 1, 1)
  const range = parseReference(`${surah}:${a}`)
  return range ?? fallback
}

export function buildQueryString(range: Pick<VerseRange, 'surah' | 'from' | 'to'>): string {
  const params = new URLSearchParams()
  params.set('s', String(range.surah))
  params.set('a', formatAyahParam(range.from, range.to))
  return `?${params.toString()}`
}
