/** @jsxImportSource react */
// The verses of the chosen range together with their mushaf fonts, for both editors.
import { useEffect, useMemo, useState } from 'react'
import { loadVerseFonts, versesHaveFonts } from '../../editor/qcf'
import type { SurahData, VerseData, VerseRange } from '../../lib/reference'

export type VersesStatus = 'loading' | 'ready' | 'data_failed' | 'font_failed'

const surahCache = new Map<number, SurahData>()

async function fetchSurah(n: number): Promise<SurahData> {
  const cached = surahCache.get(n)
  if (cached) return cached
  const res = await fetch(`/data/surah/${n}.json`, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = (await res.json()) as SurahData
  surahCache.set(n, data)
  return data
}

export function useVerses(range: VerseRange, fontBaseUrl: string) {
  const [loaded, setLoaded] = useState<SurahData | null>(null)
  const [failedSurah, setFailedSurah] = useState<number | null>(null)
  // The verses whose fonts have settled: tells a failure of these verses from one of the verses before.
  const [settledVerses, setSettledVerses] = useState<VerseData[] | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setFailedSurah(null)
    fetchSurah(range.surah)
      .then((data) => { if (active) setLoaded(data) })
      .catch(() => { if (active) setFailedSurah(range.surah) })
    return () => { active = false }
  }, [range.surah, attempt])

  const surahData = loaded?.s === range.surah ? loaded : null
  const selectedVerses = useMemo(
    () => surahData?.verses.filter((v) => v.a >= range.from && v.a <= range.to) ?? [],
    [surahData, range],
  )

  useEffect(() => {
    if (selectedVerses.length === 0) return
    let active = true
    setSettledVerses(null)
    void loadVerseFonts(fontBaseUrl, selectedVerses).then(() => { if (active) setSettledVerses(selectedVerses) })
    return () => { active = false }
  }, [selectedVerses, fontBaseUrl, attempt])

  // Asked of the fonts themselves in every render, so it is never "ready" for the verses before.
  const status: VersesStatus = versesHaveFonts(selectedVerses)
    ? 'ready'
    : !surahData && failedSurah === range.surah
      ? 'data_failed'
      : surahData && settledVerses === selectedVerses
        ? 'font_failed'
        : 'loading'

  return { surahData, selectedVerses, status, retry: () => setAttempt((n) => n + 1) }
}
