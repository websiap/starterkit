/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Download,
  Film,
  Image as ImageIcon,
  List,
  Moon,
  Palette,
  Pause,
  Play,
  Share2,
  Shuffle,
  Sun,
  UserCircle2,
  Video,
  X,
} from 'lucide-react'
import { usePublicSettings, useSiteTitle } from '@/ui/site'
import { useTheme } from '@/ui/theme'
import {
  CURATED_THEME_LABELS,
  CURATED_THEMES,
  type CuratedTheme,
  type CuratedVerse,
  type Reciter,
} from '../../contract'
import {
  buildVerseAudioUrl,
  estimateWordTimings,
  parseQuranComSegments,
  suggestArabicPhrases,
  suggestTranslationSegments,
  type WordTiming,
} from '../../lib/phrases'
import {
  buildQueryString,
  clampRange,
  formatReferenceLabel,
  MAX_IMAGE_VERSES,
  parseQueryReference,
  parseReference,
  type SurahData,
  type SurahMeta,
  type VerseRange,
} from '../../lib/reference'
import { loadSavedDesign, saveDesign } from '../../editor/designStorage'
import { encodeVideoClientSide, VideoUnsupportedError, type EncodeProgress, type EncodeResult } from '../../editor/encodeVideo'
import { loadQcfPages } from '../../editor/qcf'
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  QUICK_TEMPLATES,
  type AspectRatioKey,
  type ImageDesign,
  type LogoAlign,
  type LogoMode,
  type SocialPosition,
  type VerticalPos,
} from '../../editor/renderImage'
import {
  defaultVideoCover,
  renderVideoFrame,
  totalVideoDurationMs,
  type VerseVideoTrack,
  type VideoCoverConfig,
  type VideoQuality,
  type VideoRenderState,
  type VideoTextMode,
} from '../../editor/renderVideoFrame'
import {
  SOCIAL_META,
  SOCIAL_PLATFORMS,
  type SocialDisplayStyle,
  type SocialIconStyle,
  type SocialPlatform,
} from '../../editor/socialIcons'
import { DEFAULT_QCF_FONT_BASE_URL, DEFAULT_SOURCE_CREDIT } from '../../settings'
import { COPY, loadLang } from './i18n'

const STORAGE_LOGO_KEY = 'sebarayat.customLogo'
const surahCache = new Map<number, SurahData>()

async function fetchSurah(n: number): Promise<SurahData> {
  const cached = surahCache.get(n)
  if (cached) return cached
  const res = await fetch(`/data/surah/${n}.json`)
  if (!res.ok) throw new Error(`Gagal memuat surah ${n}`)
  const data = (await res.json()) as SurahData
  surahCache.set(n, data)
  return data
}

function formatClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function VideoEditor() {
  const title = useSiteTitle()
  const settings = usePublicSettings()
  const { dark, setTheme } = useTheme()

  const qcfBaseUrl =
    (typeof settings['sebarayat.qcfFontBaseUrl'] === 'string' && settings['sebarayat.qcfFontBaseUrl'].trim()) ||
    DEFAULT_QCF_FONT_BASE_URL
  const sourceCredit =
    (typeof settings['sebarayat.sourceCredit'] === 'string' && settings['sebarayat.sourceCredit'].trim()) ||
    DEFAULT_SOURCE_CREDIT

  const [step, setStep] = useState<'verses' | 'look' | 'social'>('verses')
  const [surahs, setSurahs] = useState<SurahMeta[]>([])
  const [curated, setCurated] = useState<CuratedVerse[]>([])
  const [reciters, setReciters] = useState<Reciter[]>([])
  const [reciterSlug, setReciterSlug] = useState('alafasy')
  const [themeFilter, setThemeFilter] = useState<'all' | CuratedTheme>('all')
  const [listOpen, setListOpen] = useState(false)

  const [range, setRange] = useState<VerseRange>(() =>
    parseQueryReference(typeof window !== 'undefined' ? window.location.search : ''),
  )
  const [refInput, setRefInput] = useState('')
  const [refNote, setRefNote] = useState<string | null>(null)
  const [surahData, setSurahData] = useState<SurahData | null>(null)
  const [loadedPages, setLoadedPages] = useState<Set<number>>(() => new Set())
  const [design, setDesign] = useState<ImageDesign>(() => loadSavedDesign())

  // Video options
  const [textMode, setTextMode] = useState<VideoTextMode>('per_verse')
  const [maxPhraseWords, setMaxPhraseWords] = useState(4)
  const [wordByWord, setWordByWord] = useState(true)
  const [wordGlow, setWordGlow] = useState(true)
  const [perPhraseTranslation, setPerPhraseTranslation] = useState(true)
  const [timingSource, setTimingSource] = useState<'quran_com' | 'estimate'>('quran_com')
  const [movingBg, setMovingBg] = useState(true)
  const [quality, setQuality] = useState<VideoQuality>('720p')
  const [cover, setCover] = useState<VideoCoverConfig>(() => defaultVideoCover())
  const [previewCoverOnly, setPreviewCoverOnly] = useState(false)

  // Local media
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null)
  const [bgVideo, setBgVideo] = useState<HTMLVideoElement | null>(null)
  const [bgVideoName, setBgVideoName] = useState<string | null>(null)
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null)

  // Decoded audio & timings per verse
  const [audioBuffers, setAudioBuffers] = useState<Array<AudioBuffer | null>>([])
  const [verseDurationsMs, setVerseDurationsMs] = useState<number[]>([])
  const [wordTimingsByVerse, setWordTimingsByVerse] = useState<WordTiming[][]>([])
  const [audioStatus, setAudioStatus] = useState<string | null>(null)
  const [audioLoading, setAudioLoading] = useState(false)

  // Tap-sync overrides for phrase mode (verse 0)
  const [tapSyncActive, setTapSyncActive] = useState(false)
  const [tapMarksMs, setTapMarksMs] = useState<number[]>([])

  // Playback & encoding
  const [playing, setPlaying] = useState(false)
  const [playheadMs, setPlayheadMs] = useState(0)
  const [encoding, setEncoding] = useState<EncodeProgress | null>(null)
  const [encodeError, setEncodeError] = useState<string | null>(null)
  const [result, setResult] = useState<EncodeResult | null>(null)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const rafRef = useRef<number | null>(null)

  useEffect(() => { saveDesign(design) }, [design])

  // Load metadata (surahs, curated, reciters, logo)
  useEffect(() => {
    let active = true
    fetch('/data/surahs.json')
      .then((r) => (r.ok ? (r.json() as Promise<SurahMeta[]>) : Promise.reject()))
      .then((list) => { if (active) setSurahs(list) })
      .catch(() => {})

    fetch('/api/sebarayat/curated')
      .then((r) => (r.ok ? (r.json() as Promise<{ items: CuratedVerse[] }>) : Promise.reject()))
      .then((d) => { if (active) setCurated(d.items) })
      .catch(() => {})

    fetch('/api/sebarayat/reciters')
      .then((r) => (r.ok ? (r.json() as Promise<{ items: Reciter[] }>) : Promise.reject()))
      .then((d) => {
        if (!active) return
        setReciters(d.items)
        if (d.items.length > 0 && !d.items.some((r) => r.slug === reciterSlug)) {
          setReciterSlug(d.items[0].slug)
        }
      })
      .catch(() => {})

    try {
      const savedLogo = localStorage.getItem(STORAGE_LOGO_KEY)
      if (savedLogo) {
        const img = new Image()
        img.onload = () => { if (active) setLogoImage(img) }
        img.src = savedLogo
      }
    } catch { /* ignore */ }

    return () => { active = false }
  }, [])

  // Sync URL query
  useEffect(() => {
    const next = buildQueryString(range)
    if (window.location.search !== next) {
      window.history.replaceState(null, '', `${window.location.pathname}${next}`)
    }
    setResult(null)
    setTapMarksMs([])
  }, [range])

  // Fetch surah JSON
  useEffect(() => {
    let active = true
    fetchSurah(range.surah)
      .then((data) => { if (active) setSurahData(data) })
      .catch(() => {})
    return () => { active = false }
  }, [range.surah])

  const selectedVerses = useMemo(() => {
    if (!surahData || surahData.s !== range.surah) return []
    return surahData.verses.filter((v) => v.a >= range.from && v.a <= range.to)
  }, [surahData, range])

  const activeReciter = reciters.find((r) => r.slug === reciterSlug) ?? reciters[0] ?? null

  // Load QCF v2 fonts
  useEffect(() => {
    if (selectedVerses.length === 0) return
    const pages = new Set<number>()
    for (const v of selectedVerses) {
      pages.add(v.p)
      for (const w of v.w) pages.add(w[1])
    }
    let active = true
    loadQcfPages(qcfBaseUrl, [...pages]).then((okPages) => {
      if (!active) return
      setLoadedPages((prev) => {
        const next = new Set(prev)
        for (const p of okPages) next.add(p)
        return next
      })
    })
    return () => { active = false }
  }, [selectedVerses, qcfBaseUrl])

  // Fetch & decode per-verse MP3 audio + optional Quran.com word timings
  useEffect(() => {
    if (selectedVerses.length === 0 || !activeReciter) return
    let active = true
    stopPlayback()
    setResult(null)
    setAudioLoading(true)
    setAudioStatus(`Memuat murottal ${activeReciter.name}… 0/${selectedVerses.length} ayat`)

    ;(async () => {
      const ctx = new AudioContext()
      const decoded: Array<AudioBuffer | null> = []
      const durations: number[] = []
      const timings: WordTiming[][] = []

      // Optional Quran.com word segments + matching Quran.com MP3 URL so audio & timestamps match 100%
      const qcomByKey = new Map<string, { segments?: number[][]; url?: string }>()
      if (timingSource === 'quran_com' && activeReciter.quranComId) {
        try {
          let page = 1
          while (page <= 6) {
            const url = `https://api.quran.com/api/v4/recitations/${activeReciter.quranComId}/by_chapter/${range.surah}?fields=segments&per_page=50&page=${page}`
            const r = await fetch(url)
            if (!r.ok) break
            const j = (await r.json()) as {
              audio_files?: Array<{ verse_key: string; url?: string; segments?: number[][] }>
              pagination?: { next_page: number | null }
            }
            for (const f of j.audio_files ?? []) {
              const fullUrl = f.url
                ? f.url.startsWith('http')
                  ? f.url
                  : `https://verses.quran.com/${f.url.replace(/^\/+/, '')}`
                : undefined
              qcomByKey.set(f.verse_key, { segments: f.segments, url: fullUrl })
            }
            if (!j.pagination?.next_page) break
            page = j.pagination.next_page
          }
        } catch { /* fallback to EveryAyah + estimate */ }
      }

      for (let i = 0; i < selectedVerses.length; i++) {
        if (!active) break
        const v = selectedVerses[i]
        const qcom = qcomByKey.get(`${range.surah}:${v.a}`)
        const candidates = [
          ...(qcom?.url ? [qcom.url] : []),
          buildVerseAudioUrl(activeReciter.audioBaseUrl, range.surah, v.a),
        ]
        let buf: AudioBuffer | null = null
        for (const mp3Url of candidates) {
          try {
            const res = await fetch(mp3Url)
            if (res.ok) {
              const arr = await res.arrayBuffer()
              buf = await ctx.decodeAudioData(arr)
              break
            }
          } catch { /* try next candidate */ }
        }

        const durMs = buf ? Math.round(buf.duration * 1000) : Math.max(3500, v.w.length * 650)
        decoded.push(buf)
        durations.push(durMs)

        const phraseWords = v.w.map((w) => ({ uthmani: w[2], isEnd: w[3] === 1 }))
        timings.push(
          timingSource === 'quran_com' && qcom?.segments
            ? parseQuranComSegments(qcom.segments, phraseWords, durMs)
            : estimateWordTimings(phraseWords, durMs),
        )
        if (active) setAudioStatus(`Memuat murottal ${activeReciter.name}… ${i + 1}/${selectedVerses.length} ayat`)
      }

      await ctx.close().catch(() => {})
      if (!active) return
      setAudioBuffers(decoded)
      setVerseDurationsMs(durations)
      setWordTimingsByVerse(timings)
      setAudioLoading(false)
      setPlayheadMs(0)
      setAudioStatus(
        decoded.some(Boolean)
          ? `Audio ${activeReciter.name} siap (${decoded.filter(Boolean).length}/${selectedVerses.length} ayat).`
          : 'Audio qari tidak dapat diakses (CORS/jaringan); durasi diestimasi otomatis.',
      )
    })()

    return () => { active = false }
  }, [selectedVerses, activeReciter, range.surah, timingSource])

  // Build tracks
  const tracks = useMemo<VerseVideoTrack[]>(() => {
    return selectedVerses.map((v, idx) => {
      const phraseWords = v.w.map((w) => ({ uthmani: w[2], isEnd: w[3] === 1 }))
      const phrases = suggestArabicPhrases(phraseWords, maxPhraseWords)
      const transWords = v.t.trim().split(/\s+/).filter(Boolean)
      const transSegments = suggestTranslationSegments(transWords, phrases.length)
      const durationMs = verseDurationsMs[idx] ?? Math.max(3500, phraseWords.length * 650)
      const wordTimings = wordTimingsByVerse[idx] ?? estimateWordTimings(phraseWords, durationMs)
      const phraseStartMs =
        idx === 0 && tapMarksMs.length === phrases.length ? tapMarksMs : undefined
      return { verse: v, durationMs, phrases, transSegments, wordTimings, phraseStartMs }
    })
  }, [selectedVerses, maxPhraseWords, verseDurationsMs, wordTimingsByVerse, tapMarksMs])

  const totalMs = useMemo(() => totalVideoDurationMs(tracks, cover), [tracks, cover])

  const renderState = useMemo<VideoRenderState | null>(() => {
    if (!surahData || tracks.length === 0) return null
    return {
      surah: range.surah,
      surahName: surahData.name,
      surahArabic: surahData.arabic,
      from: range.from,
      to: range.to,
      tracks,
      loadedQcfPages: loadedPages,
      sourceCredit,
      siteTitle: title,
      design,
      bgImage,
      bgVideo,
      logoImage,
      textMode,
      wordByWord,
      wordGlow,
      perPhraseTranslation,
      movingBg,
      cover,
    }
  }, [
    surahData,
    tracks,
    range,
    loadedPages,
    sourceCredit,
    title,
    design,
    bgImage,
    bgVideo,
    logoImage,
    textMode,
    wordByWord,
    wordGlow,
    perPhraseTranslation,
    movingBg,
    cover,
  ])

  // Render preview canvas whenever playhead or state changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !renderState) return
    renderVideoFrame(canvas, renderState, playheadMs, previewCoverOnly)
  }, [renderState, playheadMs, previewCoverOnly])

  function stopPlayback() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    for (const s of activeSourcesRef.current) {
      try { s.stop() } catch { /* ignore */ }
    }
    activeSourcesRef.current = []
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    if (bgVideo) bgVideo.pause()
    setPlaying(false)
    setTapSyncActive(false)
  }

  function togglePlayback(startTapSync = false) {
    if (playing) {
      stopPlayback()
      return
    }
    if (!renderState || totalMs <= 0) return
    setPreviewCoverOnly(false)
    const startOffsetMs = playheadMs >= totalMs - 100 || startTapSync ? 0 : playheadMs
    if (startTapSync) setTapMarksMs([0])

    // Schedule decoded audio buffers from startOffsetMs
    const ctx = new AudioContext()
    audioCtxRef.current = ctx
    const coverMs = cover.enabled ? Math.round(cover.durationSec * 1000) : 0
    let trackCursorMs = coverMs
    const sources: AudioBufferSourceNode[] = []

    for (let i = 0; i < tracks.length; i++) {
      const buf = audioBuffers[i]
      const durMs = tracks[i].durationMs
      const trackEndMs = trackCursorMs + durMs
      if (buf && trackEndMs > startOffsetMs) {
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(ctx.destination)
        if (startOffsetMs <= trackCursorMs) {
          src.start(ctx.currentTime + (trackCursorMs - startOffsetMs) / 1000)
        } else {
          src.start(ctx.currentTime, (startOffsetMs - trackCursorMs) / 1000)
        }
        sources.push(src)
      }
      trackCursorMs = trackEndMs
    }
    activeSourcesRef.current = sources

    if (bgVideo && bgVideo.duration) {
      bgVideo.currentTime = (startOffsetMs / 1000) % bgVideo.duration
      bgVideo.play().catch(() => {})
    }

    const wallStart = performance.now() - startOffsetMs
    setPlaying(true)
    if (startTapSync) setTapSyncActive(true)

    const tick = () => {
      const nowMs = performance.now() - wallStart
      if (nowMs >= totalMs) {
        setPlayheadMs(totalMs)
        stopPlayback()
        return
      }
      setPlayheadMs(nowMs)
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  function recordTapSync() {
    if (!tapSyncActive || tracks.length === 0) return
    const coverMs = cover.enabled ? Math.round(cover.durationSec * 1000) : 0
    const local = Math.max(0, Math.round(playheadMs - coverMs))
    setTapMarksMs((prev) => {
      if (prev.length >= tracks[0].phrases.length) return prev
      return [...prev, local]
    })
  }

  async function handleCreateVideo() {
    if (!renderState) return
    stopPlayback()
    setEncodeError(null)
    setResult(null)
    setEncoding({ stage: 'preparing', percent: 1 })
    try {
      const res = await encodeVideoClientSide(renderState, audioBuffers, quality, setEncoding)
      setResult(res)
      fetch('/api/sebarayat/hit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'video_export' }),
      }).catch(() => {})
    } catch (err) {
      console.error('sebarayat: video export failed', err)
      const t = COPY[loadLang()]
      setEncodeError(err instanceof VideoUnsupportedError ? t.videoUnsupported : t.videoFailed)
    } finally {
      setEncoding(null)
    }
  }

  function handleDownloadVideo() {
    if (!result) return
    const ayahPart = range.from === range.to ? String(range.from) : `${range.from}-${range.to}`
    const url = URL.createObjectURL(result.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sebarayat-${range.surah}-${ayahPart}.${result.extension}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  async function handleShareVideo() {
    if (!result) return
    const ayahPart = range.from === range.to ? String(range.from) : `${range.from}-${range.to}`
    const file = new File([result.blob], `sebarayat-${range.surah}-${ayahPart}.${result.extension}`, { type: result.mimeType })
    if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      try {
        await navigator.share({ files: [file], title })
        return
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
      }
    }
    handleDownloadVideo()
  }

  function handleBgVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    const vid = document.createElement('video')
    vid.src = url
    vid.muted = true
    vid.loop = true
    vid.playsInline = true
    vid.onloadeddata = () => {
      setBgVideo(vid)
      setBgVideoName(file.name)
      setBgImage(null)
    }
    vid.load()
    e.target.value = ''
  }

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      setBgImage(img)
      setBgVideo(null)
      setBgVideoName(null)
    }
    img.src = url
    e.target.value = ''
  }

  const filteredCurated = useMemo(
    () => (themeFilter === 'all' ? curated : curated.filter((c) => c.theme === themeFilter)),
    [curated, themeFilter],
  )
  const ratioInfo = ASPECT_RATIOS[design.ratio]
  const currentSurahMeta = surahs.find((s) => s.n === range.surah)
  const maxAyah = currentSurahMeta?.count ?? surahData?.verses.length ?? 286

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3 sm:flex-nowrap">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground font-semibold">
              س
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight">{title} · Video</h1>
              <p className="text-xs text-muted-foreground">Video dakwah: ayat, murottal, dan latar bergerak — 100% di perangkat Anda.</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5" role="tablist" aria-label="Jenis output">
              <a
                href={`/${buildQueryString(range)}`}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Gambar
              </a>
              <a
                href={`/video${buildQueryString(range)}`}
                className="rounded-md bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs"
              >
                Video
              </a>
            </div>
            <button
              type="button"
              onClick={() => setTheme(dark ? 'light' : 'dark')}
              aria-label={dark ? 'Mode terang' : 'Mode gelap'}
              className="inline-flex size-9 items-center justify-center rounded-md border border-border bg-background hover:bg-accent"
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <a
              href="/app"
              className="inline-flex h-9 items-center rounded-md border border-border px-3 text-xs font-medium hover:bg-accent"
            >
              Admin
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
        {/* Left: Video preview & transport */}
        <section className="space-y-3 lg:sticky lg:top-6">
          <div className="flex items-center justify-center rounded-xl border border-border bg-muted/40 p-3">
            <canvas
              ref={canvasRef}
              aria-label={surahData ? `Pratinjau video ${formatReferenceLabel(surahData.name, range.surah, range.from, range.to)}` : 'Pratinjau video ayat'}
              className="max-h-[62vh] w-auto max-w-full rounded-lg shadow-md"
              style={{ aspectRatio: `${ratioInfo.w} / ${ratioInfo.h}` }}
            />
          </div>

          {audioStatus && <p className="text-center text-xs text-muted-foreground">{audioStatus}</p>}

          {/* Playback transport */}
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <button
              type="button"
              onClick={() => togglePlayback(false)}
              aria-label={playing ? 'Jeda pratinjau' : 'Putar pratinjau dengan audio'}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <input
              type="range"
              aria-label="Posisi pratinjau"
              min={0}
              max={Math.max(100, totalMs)}
              value={Math.min(totalMs, playheadMs)}
              onChange={(e) => {
                stopPlayback()
                setPlayheadMs(Number(e.target.value))
              }}
              className="flex-1 accent-primary"
            />
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {formatClock(playheadMs)} / {formatClock(totalMs)}
            </span>
          </div>

          {tapSyncActive && tracks[0] && (
            <button
              type="button"
              onClick={recordTapSync}
              className="h-11 w-full rounded-lg bg-amber-500 text-sm font-semibold text-black shadow hover:bg-amber-400"
            >
              Ketuk saat frasa berikutnya mulai ({tapMarksMs.length}/{tracks[0].phrases.length})
            </button>
          )}

          {/* Create / download video */}
          {encoding ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-card p-3">
              <div className="flex justify-between text-xs font-medium">
                <span>
                  {encoding.stage === 'preparing' ? 'Menyiapkan…' : encoding.stage === 'encoding' ? 'Merender video di perangkat…' : 'Menyelesaikan MP4…'}
                </span>
                <span>{encoding.percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${encoding.percent}%` }} />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleCreateVideo}
              // Until the recitation is loaded the video would be silent, or carry that of the verse before.
              disabled={!renderState || audioLoading}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-50"
            >
              <Video className="size-4" />
              Buat video ({quality.toUpperCase()})
            </button>
          )}

          {encodeError && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {encodeError}
            </div>
          )}

          {result && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadVideo}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Download className="size-4" />
                Unduh .{result.extension.toUpperCase()} ({(result.blob.size / 1024 / 1024).toFixed(1)} MB)
              </button>
              <button
                type="button"
                onClick={handleShareVideo}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-accent"
              >
                <Share2 className="size-4" />
                Bagikan…
              </button>
            </div>
          )}
        </section>

        {/* Right: 3-step video controls */}
        <section className="space-y-5">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setStep('verses')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium sm:text-sm ${
                step === 'verses' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <BookOpen className="size-4" />
              1. Ayat &amp; Audio
            </button>
            <button
              type="button"
              onClick={() => setStep('look')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium sm:text-sm ${
                step === 'look' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <Palette className="size-4" />
              2. Tampilan &amp; Cover
            </button>
            <button
              type="button"
              onClick={() => setStep('social')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium sm:text-sm ${
                step === 'social' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <UserCircle2 className="size-4" />
              3. Sosmed &amp; Logo
            </button>
          </div>

          {/* STEP 1: VERSES & AUDIO */}
          {step === 'verses' && (
            <div className="space-y-5">
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const parsed = parseReference(refInput)
                    if (!parsed) {
                      setRefNote('Format tidak dikenali. Contoh: 2:255 atau 94:5-6.')
                      return
                    }
                    setRange(parsed)
                    setRefInput('')
                    setRefNote(null)
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={refInput}
                    onChange={(e) => setRefInput(e.target.value)}
                    placeholder="surah:ayat, mis. 2:255 atau 94:5-6"
                    className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
                    Buka
                  </button>
                </form>
                {refNote && <p className="text-xs text-amber-600">{refNote}</p>}

                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    aria-label="Surah"
                    value={range.surah}
                    onChange={(e) => setRange(clampRange(Number(e.target.value), 1, 1))}
                    className="h-10 rounded-lg border border-input bg-background px-3 text-sm sm:col-span-3"
                  >
                    {surahs.map((s) => (
                      <option key={s.n} value={s.n}>{s.n}. {s.name} ({s.count})</option>
                    ))}
                  </select>
                  <input
                    aria-label="Dari ayat"
                    type="number"
                    min={1}
                    max={maxAyah}
                    value={range.from}
                    onChange={(e) => {
                      const f = Number(e.target.value)
                      setRange(clampRange(range.surah, f, Math.max(f, range.to)))
                    }}
                    className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <input
                    aria-label="Sampai ayat"
                    type="number"
                    min={range.from}
                    max={Math.min(maxAyah, range.from + MAX_IMAGE_VERSES - 1)}
                    value={range.to}
                    onChange={(e) => setRange(clampRange(range.surah, range.from, Number(e.target.value)))}
                    className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => setRange(clampRange(range.surah, range.from, range.from))}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent"
                    >
                      Satu ayat saja
                    </button>
                  </div>
                </div>

                {/* Curated random verses */}
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Acak ayat pilihan
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setThemeFilter('all')}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${
                        themeFilter === 'all' ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'
                      }`}
                    >
                      Semua
                    </button>
                    {CURATED_THEMES.map((th) => (
                      <button
                        key={th}
                        type="button"
                        onClick={() => setThemeFilter(th)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          themeFilter === th ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'
                        }`}
                      >
                        {CURATED_THEME_LABELS[th].id}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (filteredCurated.length === 0) return
                        const candidates = filteredCurated.filter(
                          (c) => !(c.surah === range.surah && c.fromAyah === range.from && c.toAyah === range.to),
                        )
                        const pool = candidates.length > 0 ? candidates : filteredCurated
                        const p = pool[Math.floor(Math.random() * pool.length)]
                        setRange(clampRange(p.surah, p.fromAyah, p.toAyah))
                      }}
                      disabled={filteredCurated.length === 0}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-50"
                    >
                      <Shuffle className="size-3.5" />
                      Acak ayat
                    </button>
                    <button
                      type="button"
                      onClick={() => setListOpen(true)}
                      disabled={filteredCurated.length === 0}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
                    >
                      <List className="size-3.5" />
                      Pilih dari daftar · {filteredCurated.length} ayat
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dipilih dari ayat-ayat nasihat &amp; doa yang utuh maknanya agar tidak terpotong dari konteks.
                  </p>
                </div>
              </div>

              {/* Audio & text mode */}
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Audio &amp; tampilan ayat</h2>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Teks dalam video</div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {([
                      ['per_verse', 'Per ayat'],
                      ['highlight', 'Sorot ayat dibaca'],
                      ['phrases', 'Frasa mengikuti bacaan'],
                    ] as Array<[VideoTextMode, string]>).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setTextMode(k)}
                        className={`h-9 rounded-lg border px-2 text-xs font-medium ${
                          textMode === k ? 'border-primary bg-primary/10 text-foreground' : 'border-border hover:bg-accent'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {textMode === 'highlight' && tracks.length <= 1 && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      Pilih lebih dari 1 ayat (mis. 94:5-6 atau 103:1-3) agar semua ayat tampil bersamaan dan ayat yang sedang dibaca disorot.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reciter-select" className="text-xs font-medium text-muted-foreground">
                    Qari (murottal per ayat)
                  </label>
                  <select
                    id="reciter-select"
                    value={reciterSlug}
                    onChange={(e) => setReciterSlug(e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {reciters.map((r) => (
                      <option key={r.id} value={r.slug}>{r.name}</option>
                    ))}
                  </select>
                </div>

                {textMode === 'phrases' && (
                  <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-muted-foreground">Maks. kata per frasa (saran otomatis di tanda waqaf)</div>
                      <div className="flex flex-wrap gap-1.5">
                        {[2, 3, 4, 5, 6, 8].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => { setMaxPhraseWords(n); setTapMarksMs([]) }}
                            className={`h-8 w-9 rounded-md border text-xs font-medium ${
                              maxPhraseWords === n ? 'border-primary bg-primary/10' : 'border-border bg-background'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 text-xs">
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={wordByWord} onChange={(e) => setWordByWord(e.target.checked)} />
                        Kata muncul satu per satu mengikuti bacaan
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={wordGlow} onChange={(e) => setWordGlow(e.target.checked)} />
                        Kata yang sedang dibaca menyala emas
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={perPhraseTranslation} onChange={(e) => setPerPhraseTranslation(e.target.checked)} />
                        Terjemahan berganti per frasa
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTimingSource('quran_com')}
                        className={`h-8 rounded-md border text-xs ${
                          timingSource === 'quran_com' ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-background'
                        }`}
                      >
                        Timing Quran.com
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimingSource('estimate')}
                        className={`h-8 rounded-md border text-xs ${
                          timingSource === 'estimate' ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-background'
                        }`}
                      >
                        Estimasi panjang kata
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => togglePlayback(true)}
                      className="h-9 w-full rounded-md border border-primary/50 bg-background text-xs font-medium text-primary hover:bg-primary/5"
                    >
                      Mulai Tap-sync manual ({tracks[0]?.phrases.length ?? 0} frasa)
                    </button>
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={movingBg} onChange={(e) => setMovingBg(e.target.checked)} />
                  Latar belakang bergerak (zoom halus / cahaya bergeser)
                </label>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Kualitas ekspor (gratis terbuka)</div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['720p', '1080p'] as VideoQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuality(q)}
                        className={`h-9 rounded-lg border text-xs font-medium ${
                          quality === q ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                        }`}
                      >
                        {q === '720p' ? 'HD 720p (cepat)' : 'Full HD 1080p (tajam)'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: LOOK & VIDEO COVER */}
          {step === 'look' && (
            <div className="space-y-5">
              {/* Background video upload */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Video latar (opsional)</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent">
                    <Film className="size-3.5" />
                    Unggah video MP4 / WebM / MOV
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={handleBgVideoUpload} className="hidden" />
                  </label>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent">
                    <ImageIcon className="size-3.5" />
                    Unggah foto
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                  {(bgVideo || bgImage) && (
                    <button
                      type="button"
                      onClick={() => { setBgVideo(null); setBgVideoName(null); setBgImage(null) }}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-destructive/40 px-2.5 text-xs text-destructive"
                    >
                      <X className="size-3.5" /> Hapus media
                    </button>
                  )}
                </div>
                {bgVideoName && <p className="text-xs text-muted-foreground">Video latar aktif: {bgVideoName} (diproses lokal di perangkat).</p>}
              </div>

              {/* Templates & ratios */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Template &amp; ukuran</h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(Object.keys(ASPECT_RATIOS) as AspectRatioKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, ratio: key }))}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs ${
                        design.ratio === key ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                      }`}
                    >
                      {ASPECT_RATIOS[key].label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, ...tpl.patch }))}
                      className="overflow-hidden rounded-lg border border-border text-left hover:border-primary"
                    >
                      <div className="flex h-12 items-center justify-center text-xs font-medium" style={{ background: tpl.previewBg, color: tpl.previewArabic }}>
                        رَبَّنَا
                      </div>
                      <div className="px-2 py-1 text-[11px] font-medium">{tpl.name}</div>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {BACKGROUND_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      aria-label={`Latar ${p.label}`}
                      onClick={() => {
                        setBgImage(null)
                        setBgVideo(null)
                        setDesign((d) => ({ ...d, bgPreset: p.key, arabicColor: p.defaultArabic, translationColor: p.defaultTranslation }))
                      }}
                      className={`h-8 w-10 rounded-md border-2 ${design.bgPreset === p.key && !bgImage && !bgVideo ? 'border-primary' : 'border-border'}`}
                      style={{ background: `linear-gradient(135deg, ${p.stops[0]}, ${p.stops[1]})` }}
                    />
                  ))}
                </div>
              </div>

              {/* Video Cover (thumbnail) */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Sampul video (thumbnail)</h2>
                  <label className="inline-flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={cover.enabled}
                      onChange={(e) => {
                        setCover((c) => ({ ...c, enabled: e.target.checked }))
                        if (!e.target.checked) setPreviewCoverOnly(false)
                      }}
                    />
                    Aktifkan sampul
                  </label>
                </div>

                {cover.enabled && (
                  <div className="space-y-3 border-t border-border pt-3 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      {([['first', 'Ayat pertama'], ['all', 'Semua ayat terpilih']] as const).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setCover((c) => ({ ...c, content: k }))}
                          className={`h-8 rounded-md border ${cover.content === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {([['top', 'Atas'], ['center', 'Tengah'], ['bottom', 'Bawah']] as Array<[VerticalPos, string]>).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setCover((c) => ({ ...c, verticalPos: k }))}
                          className={`h-8 rounded-md border ${cover.verticalPos === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {([0.6, 1.5, 3] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setCover((c) => ({ ...c, durationSec: sec }))}
                          className={`h-8 rounded-md border ${cover.durationSec === sec ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                        >
                          {sec} detik
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={cover.showLogo} onChange={(e) => setCover((c) => ({ ...c, showLogo: e.target.checked }))} /> Logo
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={cover.showSocial} onChange={(e) => setCover((c) => ({ ...c, showSocial: e.target.checked }))} /> Sosmed
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={cover.showCalligraphy} onChange={(e) => setCover((c) => ({ ...c, showCalligraphy: e.target.checked }))} /> Kaligrafi
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={cover.showTranslation} onChange={(e) => setCover((c) => ({ ...c, showTranslation: e.target.checked }))} /> Terjemahan
                      </label>
                    </div>

                    <label className="inline-flex items-center gap-2 font-medium text-primary">
                      <input type="checkbox" checked={previewCoverOnly} onChange={(e) => setPreviewCoverOnly(e.target.checked)} />
                      Lihat sampul di pratinjau sekarang
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: SOCIAL & LOGO */}
          {step === 'social' && (
            <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
              <h2 className="text-sm font-semibold">Akun media sosial &amp; logo</h2>
              <input
                type="text"
                value={design.socialHandle}
                onChange={(e) => setDesign((d) => ({ ...d, socialHandle: e.target.value }))}
                placeholder="@namaakun"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              />
              <div className="flex flex-wrap gap-1.5">
                {SOCIAL_PLATFORMS.map((p) => {
                  const active = design.socialIcons.includes(p)
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setDesign((d) => ({
                          ...d,
                          socialIcons: active ? d.socialIcons.filter((x) => x !== p) : [...d.socialIcons, p],
                        }))
                      }
                      className={`rounded-lg border px-2.5 py-1 text-xs ${
                        active ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                      }`}
                    >
                      {SOCIAL_META[p].label}
                    </button>
                  )
                })}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {([['round', 'Bulat'], ['outline', 'Garis'], ['brand', 'Warna asli'], ['icon', 'Ikon saja']] as Array<[SocialIconStyle, string]>).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDesign((d) => ({ ...d, socialIconStyle: k }))}
                    className={`h-8 rounded-md border text-xs ${design.socialIconStyle === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([['row', 'Nama + deret ikon'], ['each', 'Tiap ikon + nama']] as Array<[SocialDisplayStyle, string]>).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDesign((d) => ({ ...d, socialDisplayStyle: k }))}
                    className={`h-8 rounded-md border text-xs ${design.socialDisplayStyle === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([['below', 'Di bawah teks'], ['bottom', 'Di bawah gambar']] as Array<[SocialPosition, string]>).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDesign((d) => ({ ...d, socialPosition: k }))}
                    className={`h-8 rounded-md border text-xs ${design.socialPosition === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-border pt-3">
                {([['default', title], ['custom', 'Logo sendiri'], ['none', 'Tanpa logo']] as Array<[LogoMode, string]>).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDesign((d) => ({ ...d, logoMode: k }))}
                    className={`h-8 rounded-md border text-xs ${design.logoMode === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {design.logoMode !== 'none' && (
                <div className="grid grid-cols-3 gap-2">
                  {([['left', 'Kiri'], ['center', 'Tengah'], ['right', 'Kanan']] as Array<[LogoAlign, string]>).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, logoAlign: k }))}
                      className={`h-8 rounded-md border text-xs ${design.logoAlign === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Curated modal */}
      {listOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setThemeFilter('all')} className={`rounded-full border px-2 py-0.5 text-[11px] ${themeFilter === 'all' ? 'bg-primary text-primary-foreground' : ''}`}>Semua</button>
                {CURATED_THEMES.map((th) => (
                  <button key={th} type="button" onClick={() => setThemeFilter(th)} className={`rounded-full border px-2 py-0.5 text-[11px] ${themeFilter === th ? 'bg-primary text-primary-foreground' : ''}`}>
                    {CURATED_THEME_LABELS[th].id}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setListOpen(false)} aria-label="Tutup" className="rounded p-1 hover:bg-accent">
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-border overflow-y-auto">
              {filteredCurated.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRange(clampRange(item.surah, item.fromAyah, item.toAyah))
                    setListOpen(false)
                  }}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-accent"
                >
                  <div>
                    <div className="font-medium">{item.title}</div>
                    <div className="text-muted-foreground">{item.surah}:{item.fromAyah}{item.toAyah > item.fromAyah ? `–${item.toAyah}` : ''}</div>
                  </div>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{CURATED_THEME_LABELS[item.theme].id}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
