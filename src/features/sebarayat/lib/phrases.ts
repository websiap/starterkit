// Pure phrase splitting, word timing estimation, and timeline lookup for Video mode.

const WAQF_MARKS = /[\u06D6-\u06DC]/ // ۖ ۗ ۘ ۙ ۚ ۛ ۜ

export type PhraseWord = {
  uthmani: string
  isEnd?: boolean
}

export type WordTiming = {
  startMs: number
  endMs: number
}

export type PhraseSlice = {
  startWord: number
  endWord: number // inclusive
}

export function buildVerseAudioUrl(audioBaseUrl: string, surah: number, ayah: number): string {
  const base = audioBaseUrl.replace(/\/+$/, '')
  const s = String(surah).padStart(3, '0')
  const a = String(ayah).padStart(3, '0')
  return `${base}/${s}${a}.mp3`
}

/**
 * Splits a verse's words into short reel-style phrases.
 * Prefers breaking immediately after waqf marks, then caps each chunk at `maxWords`.
 * End-of-verse marker (isEnd) stays attached to the final phrase.
 */
export function suggestArabicPhrases(words: readonly PhraseWord[], maxWords = 4): PhraseSlice[] {
  if (words.length === 0) return []
  const cap = Math.max(2, Math.min(12, Math.trunc(maxWords)))
  const phrases: PhraseSlice[] = []

  // First group into waqf-bounded clauses
  const clauses: Array<{ start: number; end: number }> = []
  let clauseStart = 0
  for (let i = 0; i < words.length; i++) {
    const isLast = i === words.length - 1
    const nextIsEnd = i + 1 === words.length - 1 && Boolean(words[i + 1]?.isEnd)
    if (isLast) {
      clauses.push({ start: clauseStart, end: i })
      break
    }
    if (!words[i].isEnd && WAQF_MARKS.test(words[i].uthmani) && !nextIsEnd) {
      clauses.push({ start: clauseStart, end: i })
      clauseStart = i + 1
    }
  }

  // Split clauses longer than `cap` evenly (ignore verse-end medallion when counting spoken words)
  for (const clause of clauses) {
    const endsWithMarker = Boolean(words[clause.end]?.isEnd)
    const spokenLen = clause.end - clause.start + 1 - (endsWithMarker ? 1 : 0)
    if (spokenLen <= cap) {
      phrases.push({ startWord: clause.start, endWord: clause.end })
      continue
    }
    const parts = Math.ceil(spokenLen / cap)
    const baseSize = Math.floor(spokenLen / parts)
    const extra = spokenLen % parts
    let cursor = clause.start
    for (let p = 0; p < parts; p++) {
      const size = baseSize + (p < extra ? 1 : 0)
      const isLastPart = p === parts - 1
      const end = isLastPart ? clause.end : Math.min(clause.end, cursor + size - 1)
      phrases.push({ startWord: cursor, endWord: end })
      cursor = end + 1
    }
  }

  // Never leave an isolated verse-end medallion alone in its own phrase
  if (phrases.length > 1) {
    const last = phrases[phrases.length - 1]
    if (last.startWord === last.endWord && words[last.startWord]?.isEnd) {
      phrases[phrases.length - 2].endWord = last.endWord
      phrases.pop()
    }
  }

  return phrases
}

/**
 * Splits translation words into `phraseCount` balanced segments.
 */
export function suggestTranslationSegments(transWords: readonly string[], phraseCount: number): PhraseSlice[] {
  if (transWords.length === 0 || phraseCount <= 0) return []
  const count = Math.min(phraseCount, transWords.length)
  const segments: PhraseSlice[] = []
  let cursor = 0
  for (let i = 0; i < count; i++) {
    const remainingWords = transWords.length - cursor
    const remainingParts = count - i
    const targetSize = Math.max(1, Math.round(remainingWords / remainingParts))
    let end = i === count - 1 ? transWords.length - 1 : Math.min(transWords.length - 1, cursor + targetSize - 1)

    // Snap +/- 1 word to a punctuation mark when convenient
    if (i < count - 1 && end > cursor && end + 1 < transWords.length) {
      if (!/[.,;:!?]$/.test(transWords[end]) && /[.,;:!?]$/.test(transWords[end - 1])) {
        end -= 1
      } else if (!/[.,;:!?]$/.test(transWords[end]) && /[.,;:!?]$/.test(transWords[end + 1]) && end + 1 < transWords.length - (remainingParts - 1)) {
        end += 1
      }
    }
    segments.push({ startWord: cursor, endWord: end })
    cursor = end + 1
  }
  return segments
}

/**
 * Estimates per-word timings across `durationMs` proportional to word character length.
 */
export function estimateWordTimings(words: readonly PhraseWord[], durationMs: number): WordTiming[] {
  if (words.length === 0) return []
  const safeDur = Math.max(500, durationMs)
  const weights = words.map((w) => (w.isEnd ? 1 : Math.max(2, w.uthmani.replace(/[\u064B-\u065F\u0670]/g, '').length)))
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  const out: WordTiming[] = []
  let cursor = 0
  for (let i = 0; i < words.length; i++) {
    const slice = (weights[i] / totalWeight) * safeDur
    const end = i === words.length - 1 ? safeDur : cursor + slice
    out.push({ startMs: Math.round(cursor), endMs: Math.round(end) })
    cursor = end
  }
  return out
}

/**
 * Parses Quran.com audio segments into 0-based WordTiming[].
 * Supports both 4-tuple `[idx0, pos1, startMs, endMs]` (Quran.com v4 recitations?fields=segments)
 * and 3-tuple `[pos1, startMs, endMs]`. Falls back to `estimateWordTimings` if missing.
 */
export function parseQuranComSegments(
  segments: ReadonlyArray<readonly number[]> | undefined,
  words: readonly PhraseWord[],
  durationMs: number,
): WordTiming[] {
  if (!segments || segments.length === 0 || words.length === 0) {
    return estimateWordTimings(words, durationMs)
  }
  const byPos = new Map<number, WordTiming>()
  for (const seg of segments) {
    if (seg.length >= 4) {
      const pos = Math.trunc(seg[1]) - 1
      const startMs = Math.max(0, Math.round(seg[2]))
      const endMs = Math.max(startMs, Math.round(seg[3]))
      if (pos >= 0 && pos < words.length) {
        const prev = byPos.get(pos)
        byPos.set(pos, prev ? { startMs: Math.min(prev.startMs, startMs), endMs: Math.max(prev.endMs, endMs) } : { startMs, endMs })
      }
    } else if (seg.length === 3) {
      const pos = Math.trunc(seg[0]) - 1
      const startMs = Math.max(0, Math.round(seg[1]))
      const endMs = Math.max(startMs, Math.round(seg[2]))
      if (pos >= 0 && pos < words.length) {
        byPos.set(pos, { startMs, endMs })
      }
    }
  }
  if (byPos.size === 0) return estimateWordTimings(words, durationMs)

  const fallback = estimateWordTimings(words, durationMs)
  let lastEnd = 0
  return words.map((w, i) => {
    // Verse-end medallion shares timing with the final spoken word so it appears & glows together
    if (w.isEnd && i > 0) {
      const prev = byPos.get(i - 1)
      if (prev) return { startMs: prev.startMs, endMs: Math.max(prev.endMs, durationMs) }
    }
    const found = byPos.get(i)
    if (found) {
      lastEnd = Math.max(lastEnd, found.endMs)
      return found
    }
    const startMs = Math.max(lastEnd, fallback[i].startMs)
    const endMs = Math.max(startMs + 80, fallback[i].endMs)
    lastEnd = endMs
    return { startMs, endMs }
  })
}

export type PlaybackFrameState =
  | { phase: 'cover'; coverProgress: number }
  | { phase: 'verse'; verseIndex: number; localMs: number; verseProgress: number }

export function resolvePlaybackFrame(
  timeMs: number,
  coverDurationMs: number,
  verseDurationsMs: readonly number[],
): PlaybackFrameState {
  if (coverDurationMs > 0 && timeMs < coverDurationMs) {
    return { phase: 'cover', coverProgress: Math.min(1, Math.max(0, timeMs / coverDurationMs)) }
  }
  let cursor = Math.max(0, timeMs - coverDurationMs)
  for (let i = 0; i < verseDurationsMs.length; i++) {
    const dur = Math.max(500, verseDurationsMs[i])
    if (cursor < dur || i === verseDurationsMs.length - 1) {
      return {
        phase: 'verse',
        verseIndex: i,
        localMs: Math.min(dur, Math.max(0, cursor)),
        verseProgress: Math.min(1, Math.max(0, cursor / dur)),
      }
    }
    cursor -= dur
  }
  return { phase: 'verse', verseIndex: 0, localMs: 0, verseProgress: 0 }
}
