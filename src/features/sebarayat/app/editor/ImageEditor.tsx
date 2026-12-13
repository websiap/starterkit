/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Download,
  Image as ImageIcon,
  List,
  Moon,
  Palette,
  Share2,
  Shuffle,
  Sun,
  UserCircle2,
  X,
} from 'lucide-react'
import { usePublicSettings, useSiteTitle } from '@/ui/site'
import { useTheme } from '@/ui/theme'
import {
  CURATED_THEME_LABELS,
  CURATED_THEMES,
  type CuratedTheme,
  type CuratedVerse,
} from '../../contract'
import {
  checkArabicExcerpt,
  checkTranslationExcerpt,
  normalizeWordRange,
  type WordRange,
} from '../../lib/excerpt'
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
import { loadQcfPages } from '../../editor/qcf'
import { loadSavedDesign, saveDesign } from '../../editor/designStorage'
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  defaultDesign,
  QUICK_TEMPLATES,
  renderImageToCanvas,
  TRANSLATION_FONTS,
  type AspectRatioKey,
  type ImageDesign,
  type LogoAlign,
  type LogoMode,
  type OverlayArea,
  type SocialPosition,
  type TextAlign,
  type TranslationFontKey,
  type VerticalPos,
} from '../../editor/renderImage'
import {
  SOCIAL_META,
  SOCIAL_PLATFORMS,
  type SocialDisplayStyle,
  type SocialIconStyle,
  type SocialPlatform,
} from '../../editor/socialIcons'
import { DEFAULT_QCF_FONT_BASE_URL, DEFAULT_SOURCE_CREDIT } from '../../settings'
import { COPY, type UiLang } from './i18n'

const STORAGE_LOGO_KEY = 'sebarayat.customLogo'
const STORAGE_LANG_KEY = 'sebarayat.lang'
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

export default function ImageEditor() {
  const title = useSiteTitle()
  const settings = usePublicSettings()
  const { dark, setTheme } = useTheme()

  const qcfBaseUrl =
    (typeof settings['sebarayat.qcfFontBaseUrl'] === 'string' && settings['sebarayat.qcfFontBaseUrl'].trim()) ||
    DEFAULT_QCF_FONT_BASE_URL
  const sourceCredit =
    (typeof settings['sebarayat.sourceCredit'] === 'string' && settings['sebarayat.sourceCredit'].trim()) ||
    DEFAULT_SOURCE_CREDIT

  const [lang, setLang] = useState<UiLang>(() => {
    try { return localStorage.getItem(STORAGE_LANG_KEY) === 'en' ? 'en' : 'id' } catch { return 'id' }
  })
  const t = COPY[lang]

  const [step, setStep] = useState<'verses' | 'look' | 'social'>('verses')
  const [surahs, setSurahs] = useState<SurahMeta[]>([])
  const [curated, setCurated] = useState<CuratedVerse[]>([])
  const [themeFilter, setThemeFilter] = useState<'all' | CuratedTheme>('all')
  const [listOpen, setListOpen] = useState(false)
  const [excerptOpen, setExcerptOpen] = useState(false)

  const [range, setRange] = useState<VerseRange>(() =>
    parseQueryReference(typeof window !== 'undefined' ? window.location.search : ''),
  )
  const [refInput, setRefInput] = useState('')
  const [refNote, setRefNote] = useState<string | null>(null)
  const [surahData, setSurahData] = useState<SurahData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadedPages, setLoadedPages] = useState<Set<number>>(() => new Set())
  const [fontLoading, setFontLoading] = useState(false)
  const [design, setDesign] = useState<ImageDesign>(() => loadSavedDesign())
  const [copied, setCopied] = useState(false)

  useEffect(() => { saveDesign(design) }, [design])

  // Local photo & logo images (never uploaded to server)
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null)
  const [bgPhotoName, setBgPhotoName] = useState<string | null>(null)
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null)

  // Word-range excerpts (reset when verse range changes)
  const [arabicExcerpt, setArabicExcerpt] = useState<WordRange | null>(null)
  const [arabicAnchor, setArabicAnchor] = useState<number | null>(null)
  const [transExcerpt, setTransExcerpt] = useState<WordRange | null>(null)
  const [transAnchor, setTransAnchor] = useState<number | null>(null)

  // Floating mini preview on mobile when main canvas scrolls out of view
  const [showMini, setShowMini] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewBoxRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  // Load 114-surah index + curated verses + persisted custom logo
  useEffect(() => {
    let active = true
    fetch('/data/surahs.json')
      .then((r) => (r.ok ? (r.json() as Promise<SurahMeta[]>) : Promise.reject(new Error('HTTP ' + r.status))))
      .then((list) => { if (active) setSurahs(list) })
      .catch(() => { if (active) setLoadError('Daftar surah gagal dimuat. Periksa koneksi lalu muat ulang.') })

    fetch('/api/sebarayat/curated')
      .then((r) => (r.ok ? (r.json() as Promise<{ items: CuratedVerse[] }>) : Promise.reject()))
      .then((data) => { if (active) setCurated(data.items) })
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

  // IntersectionObserver for mobile floating mini preview
  useEffect(() => {
    const el = previewBoxRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entries) => setShowMini(!entries[0]?.isIntersecting),
      { threshold: 0.15 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // Sync URL query & reset excerpts when verse range changes
  useEffect(() => {
    const next = buildQueryString(range)
    if (window.location.search !== next) {
      window.history.replaceState(null, '', `${window.location.pathname}${next}`)
    }
    setArabicExcerpt(null)
    setArabicAnchor(null)
    setTransExcerpt(null)
    setTransAnchor(null)
  }, [range])

  // Fetch selected surah JSON
  useEffect(() => {
    let active = true
    setLoadError(null)
    fetchSurah(range.surah)
      .then((data) => { if (active) setSurahData(data) })
      .catch(() => { if (active) setLoadError('Data ayat gagal dimuat. Coba lagi beberapa saat.') })
    return () => { active = false }
  }, [range.surah])

  const selectedVerses = useMemo(() => {
    if (!surahData || surahData.s !== range.surah) return []
    return surahData.verses.filter((v) => v.a >= range.from && v.a <= range.to)
  }, [surahData, range])

  // Flatten Arabic & translation words for excerpt selector
  const arabicWordList = useMemo(() => {
    const list: Array<{ uthmani: string; isEnd?: boolean }> = []
    for (const v of selectedVerses) {
      if (v.w.length > 0) {
        for (const w of v.w) list.push({ uthmani: w[2], isEnd: w[3] === 1 })
      } else {
        for (const word of v.u.split(/\s+/).filter(Boolean)) list.push({ uthmani: word })
        list.push({ uthmani: `(${v.a})`, isEnd: true })
      }
    }
    return list
  }, [selectedVerses])

  const transWordList = useMemo(
    () =>
      selectedVerses
        .map((v) => (selectedVerses.length > 1 ? `(${v.a}) ${v.t}` : v.t))
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    [selectedVerses],
  )

  const arabicCheck = useMemo(() => checkArabicExcerpt(arabicWordList, arabicExcerpt), [arabicWordList, arabicExcerpt])
  const transCheck = useMemo(() => checkTranslationExcerpt(transWordList, transExcerpt), [transWordList, transExcerpt])

  // Load QCF v2 fonts for pages touched by selectedVerses
  useEffect(() => {
    if (selectedVerses.length === 0) return
    const pages = new Set<number>()
    for (const v of selectedVerses) {
      pages.add(v.p)
      for (const w of v.w) pages.add(w[1])
    }
    let active = true
    setFontLoading(true)
    loadQcfPages(qcfBaseUrl, [...pages]).then((okPages) => {
      if (!active) return
      setLoadedPages((prev) => {
        const next = new Set(prev)
        for (const p of okPages) next.add(p)
        return next
      })
      setFontLoading(false)
    })
    return () => { active = false }
  }, [selectedVerses, qcfBaseUrl])

  // Render main canvas + mirror to floating mini preview when visible
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !surahData || selectedVerses.length === 0) return
    renderImageToCanvas(canvas, {
      surah: range.surah,
      surahName: surahData.name,
      surahArabic: surahData.arabic,
      from: range.from,
      to: range.to,
      verses: selectedVerses,
      loadedQcfPages: loadedPages,
      sourceCredit,
      siteTitle: title,
      design,
      bgImage,
      logoImage,
      arabicExcerpt,
      translationExcerpt: transExcerpt,
    })

    const mini = miniCanvasRef.current
    if (mini && showMini) {
      mini.width = canvas.width
      mini.height = canvas.height
      const mctx = mini.getContext('2d')
      mctx?.drawImage(canvas, 0, 0)
    }
  }, [
    surahData,
    selectedVerses,
    loadedPages,
    range,
    sourceCredit,
    title,
    design,
    bgImage,
    logoImage,
    arabicExcerpt,
    transExcerpt,
    showMini,
  ])

  const filteredCurated = useMemo(
    () => (themeFilter === 'all' ? curated : curated.filter((c) => c.theme === themeFilter)),
    [curated, themeFilter],
  )

  const currentSurahMeta = surahs.find((s) => s.n === range.surah)
  const maxAyah = currentSurahMeta?.count ?? surahData?.verses.length ?? 286
  const ratioInfo = ASPECT_RATIOS[design.ratio]

  function toggleLang() {
    const next: UiLang = lang === 'id' ? 'en' : 'id'
    setLang(next)
    try { localStorage.setItem(STORAGE_LANG_KEY, next) } catch { /* ignore */ }
  }

  function applyRange(next: VerseRange) {
    setRange(next)
    if (next.clamped === 'max') {
      setRefNote(`Maksimal ${MAX_IMAGE_VERSES} ayat per gambar. Disesuaikan ke ${next.surah}:${next.from}–${next.to}.`)
    } else if (next.clamped) {
      setRefNote(`Nomor ayat disesuaikan ke batas surah (${next.surah}:${next.from}${next.to > next.from ? `–${next.to}` : ''}).`)
    } else {
      setRefNote(null)
    }
  }

  function handleRefSubmit(e: React.FormEvent) {
    e.preventDefault()
    const parsed = parseReference(refInput)
    if (!parsed) {
      setRefNote('Format tidak dikenali. Contoh: 2:255 atau 94:5-6.')
      return
    }
    applyRange(parsed)
    setRefInput('')
  }

  function pickRandomCurated() {
    if (filteredCurated.length === 0) return
    const candidates = filteredCurated.filter(
      (c) => !(c.surah === range.surah && c.fromAyah === range.from && c.toAyah === range.to),
    )
    const pool = candidates.length > 0 ? candidates : filteredCurated
    const pick = pool[Math.floor(Math.random() * pool.length)]
    applyRange(clampRange(pick.surah, pick.fromAyah, pick.toAyah))
  }

  function buildCaption(): string {
    if (!surahData || selectedVerses.length === 0) return ''
    const arabic = arabicExcerpt
      ? arabicWordList
          .slice(arabicExcerpt.start, arabicExcerpt.end + 1)
          .filter((w) => !w.isEnd)
          .map((w) => w.uthmani)
          .join(' ')
      : selectedVerses.map((v) => v.u).join(' ')
    const trans = transExcerpt
      ? transWordList.slice(transExcerpt.start, transExcerpt.end + 1).join(' ')
      : transWordList.join(' ')
    const ref = formatReferenceLabel(surahData.name, range.surah, range.from, range.to)
    return `${arabic}\n\n"${trans}"\n— ${ref}\n${window.location.href}`
  }

  function trackHit(kind: 'image_export' | 'video_export') {
    fetch('/api/sebarayat/hit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }),
    }).catch(() => {})
  }

  function handleDownloadPng() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ayahPart = range.from === range.to ? String(range.from) : `${range.from}-${range.to}`
    const link = document.createElement('a')
    link.download = `sebarayat-${range.surah}-${ayahPart}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
    trackHit('image_export')
  }

  async function handleShare() {
    const canvas = canvasRef.current
    if (!canvas) return
    const caption = buildCaption()
    const ayahPart = range.from === range.to ? String(range.from) : `${range.from}-${range.to}`
    const filename = `sebarayat-${range.surah}-${ayahPart}.png`

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (blob && typeof navigator.share === 'function') {
      const file = new File([blob], filename, { type: 'image/png' })
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: caption, title })
          trackHit('image_export')
          return
        } catch (err) {
          if ((err as Error).name === 'AbortError') return
        }
      }
    }
    await handleCopyCaption()
    handleDownloadPng()
  }

  async function handleCopyCaption() {
    const text = buildCaption()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* ignore */ }
  }

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      setBgImage(img)
      setBgPhotoName(file.name)
      setDesign((d) => ({ ...d, photoZoom: 100, photoPanX: 0, photoPanY: 0 }))
    }
    img.src = url
    e.target.value = ''
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '')
      const img = new Image()
      img.onload = () => {
        setLogoImage(img)
        setDesign((d) => ({ ...d, logoMode: 'custom' }))
        try { localStorage.setItem(STORAGE_LOGO_KEY, dataUrl) } catch { /* quota */ }
      }
      img.src = dataUrl
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  function selectPreset(key: (typeof BACKGROUND_PRESETS)[number]['key']) {
    const preset = BACKGROUND_PRESETS.find((p) => p.key === key)
    if (!preset) return
    setBgImage(null)
    setBgPhotoName(null)
    setDesign((d) => ({
      ...d,
      bgPreset: key,
      arabicColor: preset.defaultArabic,
      translationColor: preset.defaultTranslation,
    }))
  }

  function toggleSocialPlatform(platform: SocialPlatform) {
    setDesign((d) => {
      const exists = d.socialIcons.includes(platform)
      return {
        ...d,
        socialIcons: exists ? d.socialIcons.filter((p) => p !== platform) : [...d.socialIcons, platform],
      }
    })
  }

  function moveSocialIcon(index: number, delta: -1 | 1) {
    setDesign((d) => {
      const next = [...d.socialIcons]
      const target = index + delta
      if (target < 0 || target >= next.length) return d
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...d, socialIcons: next }
    })
  }

  function tapArabicWord(idx: number) {
    if (arabicAnchor === null) {
      setArabicAnchor(idx)
      setArabicExcerpt({ start: idx, end: idx })
    } else {
      setArabicExcerpt(normalizeWordRange(arabicAnchor, idx, arabicWordList.length))
      setArabicAnchor(null)
    }
  }

  function tapTransWord(idx: number) {
    if (transAnchor === null) {
      setTransAnchor(idx)
      setTransExcerpt({ start: idx, end: idx })
    } else {
      setTransExcerpt(normalizeWordRange(transAnchor, idx, transWordList.length))
      setTransAnchor(null)
    }
  }

  // Pointer drag on canvas to pan uploaded photo
  function onCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!bgImage) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { x: e.clientX, y: e.clientY, panX: design.photoPanX, panY: design.photoPanY }
  }
  function onCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current
    if (!d) return
    const dx = (e.clientX - d.x) * -0.35
    const dy = (e.clientY - d.y) * -0.35
    setDesign((prev) => ({
      ...prev,
      photoPanX: Math.max(-50, Math.min(50, Math.round(d.panX + dx))),
      photoPanY: Math.max(-50, Math.min(50, Math.round(d.panY + dy))),
    }))
  }
  function onCanvasPointerUp() {
    dragRef.current = null
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground font-semibold">
              س
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight">{title}</h1>
              <p className="text-xs text-muted-foreground">{t.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-center rounded-lg border border-border bg-muted/40 p-0.5 sm:inline-flex" role="tablist" aria-label="Jenis output">
              <a
                href={`/${buildQueryString(range)}`}
                className="rounded-md bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs"
              >
                Gambar
              </a>
              <a
                href={`/video${buildQueryString(range)}`}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Video
              </a>
            </div>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === 'id' ? 'Switch to English' : 'Ganti bahasa ke Indonesia'}
              className="inline-flex h-9 items-center rounded-md border border-border bg-background px-2.5 text-xs font-semibold hover:bg-accent"
            >
              {lang === 'id' ? 'EN' : 'ID'}
            </button>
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

      {/* Main workspace */}
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start">
        {/* Left: Live preview */}
        <section className="space-y-3 lg:sticky lg:top-6">
          {loadError && (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {loadError}
            </div>
          )}

          <div ref={previewBoxRef} className="flex items-center justify-center rounded-xl border border-border bg-muted/40 p-3">
            <canvas
              ref={canvasRef}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              aria-label={surahData ? `Pratinjau gambar ${formatReferenceLabel(surahData.name, range.surah, range.from, range.to)}` : 'Pratinjau gambar ayat'}
              className={`max-h-[66vh] w-auto max-w-full rounded-lg shadow-md ${bgImage ? 'cursor-grab active:cursor-grabbing touch-none' : ''}`}
              style={{ aspectRatio: `${ratioInfo.w} / ${ratioInfo.h}` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{ratioInfo.label} ({ratioInfo.w}×{ratioInfo.h})</span>
            <button
              type="button"
              onClick={() => setStep('social')}
              className="font-medium text-primary hover:underline"
            >
              {t.editSocial}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={selectedVerses.length === 0}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-50 sm:text-sm"
            >
              <Download className="size-4" />
              {t.downloadPng}
            </button>
            <button
              type="button"
              onClick={handleShare}
              disabled={selectedVerses.length === 0}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-50 sm:text-sm"
            >
              <Share2 className="size-4" />
              {t.share}
            </button>
            <button
              type="button"
              onClick={handleCopyCaption}
              disabled={selectedVerses.length === 0}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-50 sm:text-sm"
            >
              {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              {copied ? t.copied : t.copyText}
            </button>
          </div>

          {fontLoading && (
            <p className="text-center text-xs text-muted-foreground">Memuat font Mushaf Madinah…</p>
          )}
        </section>

        {/* Right: 3-step controls */}
        <section className="space-y-5">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setStep('verses')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition sm:text-sm ${
                step === 'verses' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpen className="size-4" />
              {t.step1}
            </button>
            <button
              type="button"
              onClick={() => setStep('look')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition sm:text-sm ${
                step === 'look' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Palette className="size-4" />
              {t.step2}
            </button>
            <button
              type="button"
              onClick={() => setStep('social')}
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition sm:text-sm ${
                step === 'social' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <UserCircle2 className="size-4" />
              {t.step3}
            </button>
          </div>

          {/* STEP 1: VERSES */}
          {step === 'verses' && (
            <div className="space-y-5">
              <div className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t.typeRef}
                  </label>
                  <form onSubmit={handleRefSubmit} className="flex gap-2">
                    <input
                      type="text"
                      value={refInput}
                      onChange={(e) => setRefInput(e.target.value)}
                      placeholder="surah:ayat, mis. 2:255 atau 94:5-6"
                      className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      type="submit"
                      className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-95"
                    >
                      {t.open}
                    </button>
                  </form>
                  <p className="text-xs text-muted-foreground">{t.refHint}</p>
                  {refNote && <p className="text-xs text-amber-600 dark:text-amber-400">{refNote}</p>}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-3">
                    <label htmlFor="surah-select" className="text-xs font-medium text-muted-foreground">{t.surah}</label>
                    <select
                      id="surah-select"
                      value={range.surah}
                      onChange={(e) => applyRange(clampRange(Number(e.target.value), 1, 1))}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                    >
                      {surahs.map((s) => (
                        <option key={s.n} value={s.n}>
                          {s.n}. {s.name} ({s.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="from-ayah" className="text-xs font-medium text-muted-foreground">{t.fromVerse}</label>
                    <input
                      id="from-ayah"
                      type="number"
                      min={1}
                      max={maxAyah}
                      value={range.from}
                      onChange={(e) => {
                        const nextFrom = Number(e.target.value)
                        applyRange(clampRange(range.surah, nextFrom, Math.max(nextFrom, range.to)))
                      }}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="to-ayah" className="text-xs font-medium text-muted-foreground">{t.toVerse}</label>
                    <input
                      id="to-ayah"
                      type="number"
                      min={range.from}
                      max={Math.min(maxAyah, range.from + MAX_IMAGE_VERSES - 1)}
                      value={range.to}
                      onChange={(e) => applyRange(clampRange(range.surah, range.from, Number(e.target.value)))}
                      className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => applyRange(clampRange(range.surah, range.from, range.from))}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent"
                    >
                      {t.singleVerse}
                    </button>
                  </div>
                </div>

                {/* Curated random verses */}
                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t.randomTitle}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setThemeFilter('all')}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${
                        themeFilter === 'all' ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'
                      }`}
                    >
                      {t.allThemes}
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
                        {CURATED_THEME_LABELS[th][lang]}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={pickRandomCurated}
                      disabled={filteredCurated.length === 0}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-50"
                    >
                      <Shuffle className="size-3.5" />
                      {t.randomBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setListOpen(true)}
                      disabled={filteredCurated.length === 0}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium hover:bg-accent disabled:opacity-50"
                    >
                      <List className="size-3.5" />
                      {t.chooseList} · {filteredCurated.length} {t.versesUnit}
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">{t.curatedNote}</p>
                </div>
              </div>

              {/* Word-range excerpt selector */}
              <div className="rounded-xl border border-border bg-card">
                <button
                  type="button"
                  onClick={() => setExcerptOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold sm:px-5"
                >
                  <span>{t.excerptTitle}</span>
                  <ChevronDown className={`size-4 transition ${excerptOpen ? 'rotate-180' : ''}`} />
                </button>
                {excerptOpen && (
                  <div className="space-y-4 border-t border-border px-4 py-4 sm:px-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">{t.excerptHint}</p>
                      {(arabicExcerpt || transExcerpt) && (
                        <button
                          type="button"
                          onClick={() => {
                            setArabicExcerpt(null)
                            setArabicAnchor(null)
                            setTransExcerpt(null)
                            setTransAnchor(null)
                          }}
                          className="shrink-0 text-xs font-medium text-primary hover:underline"
                        >
                          {t.excerptReset}
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-muted-foreground">Arab</div>
                      <div dir="rtl" className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-muted/30 p-2.5">
                        {arabicWordList.map((w, idx) => {
                          const selected = arabicExcerpt && idx >= arabicExcerpt.start && idx <= arabicExcerpt.end
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => tapArabicWord(idx)}
                              className={`rounded px-1.5 py-0.5 text-base transition ${
                                selected
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-background hover:bg-accent'
                              }`}
                            >
                              {w.isEnd ? '۝' : w.uthmani}
                            </button>
                          )
                        })}
                      </div>
                      {arabicCheck.warning && (
                        <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          {arabicCheck.warning}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-muted-foreground">Terjemahan</div>
                      <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-muted/30 p-2.5">
                        {transWordList.map((word, idx) => {
                          const selected = transExcerpt && idx >= transExcerpt.start && idx <= transExcerpt.end
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => tapTransWord(idx)}
                              className={`rounded px-1.5 py-0.5 text-xs transition ${
                                selected
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-background hover:bg-accent'
                              }`}
                            >
                              {word}
                            </button>
                          )
                        })}
                      </div>
                      {transCheck.warning && (
                        <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          {transCheck.warning}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: LOOK */}
          {step === 'look' && (
            <div className="space-y-5">
              {/* Quick templates */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div>
                  <h2 className="text-sm font-semibold">{t.templatesTitle}</h2>
                  <p className="text-xs text-muted-foreground">{t.templatesHint}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      title={tpl.desc}
                      onClick={() => setDesign((d) => ({ ...d, ...tpl.patch }))}
                      className="group overflow-hidden rounded-lg border border-border text-left transition hover:border-primary"
                    >
                      <div
                        className="flex h-16 flex-col items-center justify-center px-2 text-center"
                        style={{ background: tpl.previewBg }}
                      >
                        <span className="text-sm font-medium" style={{ color: tpl.previewArabic }}>رَبَّنَا</span>
                        <span className="truncate text-[10px]" style={{ color: tpl.previewTrans }}>Wahai Tuhan kami…</span>
                      </div>
                      <div className="bg-card px-2 py-1.5 text-[11px] font-medium">{tpl.name}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Size & background */}
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.sizeBgTitle}</h2>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(Object.keys(ASPECT_RATIOS) as AspectRatioKey[]).map((key) => {
                    const info = ASPECT_RATIOS[key]
                    const active = design.ratio === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDesign((d) => ({ ...d, ratio: key }))}
                        className={`rounded-lg border px-3 py-2 text-left transition ${
                          active ? 'border-primary bg-primary/10 text-foreground' : 'border-border hover:bg-accent'
                        }`}
                      >
                        <div className="text-xs font-semibold">{info.label}</div>
                        <div className="text-[11px] text-muted-foreground">{info.hint}</div>
                      </button>
                    )
                  })}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Warna &amp; foto latar</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {BACKGROUND_PRESETS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        title={p.label}
                        aria-label={`Latar ${p.label}`}
                        onClick={() => selectPreset(p.key)}
                        className={`h-9 w-11 rounded-lg border-2 transition ${
                          !bgImage && design.bgPreset === p.key ? 'border-primary scale-105' : 'border-border'
                        }`}
                        style={{ background: `linear-gradient(135deg, ${p.stops[0]}, ${p.stops[1]})` }}
                      />
                    ))}
                    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs">
                      <input
                        type="color"
                        value={design.customBg}
                        onChange={(e) => {
                          setBgImage(null)
                          setBgPhotoName(null)
                          setDesign((d) => ({ ...d, bgPreset: 'custom', customBg: e.target.value }))
                        }}
                        className="size-5 cursor-pointer border-0 bg-transparent p-0"
                      />
                      Kustom
                    </label>
                    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent">
                      <ImageIcon className="size-3.5" />
                      {t.uploadPhoto}
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                    </label>
                    {bgImage && (
                      <button
                        type="button"
                        onClick={() => { setBgImage(null); setBgPhotoName(null) }}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10"
                      >
                        <X className="size-3.5" />
                        {t.removePhoto}
                      </button>
                    )}
                  </div>
                </div>

                {/* Photo zoom, pan & overlay controls */}
                {bgImage && (
                  <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium truncate">{bgPhotoName}</span>
                      <span className="text-muted-foreground">{t.dragPhotoHint}</span>
                    </div>
                    <SliderRow label="Zoom foto" value={design.photoZoom} unit="%" min={100} max={250} onChange={(v) => setDesign((d) => ({ ...d, photoZoom: v }))} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <SliderRow label="Geser horizontal" value={design.photoPanX} unit="%" min={-50} max={50} onChange={(v) => setDesign((d) => ({ ...d, photoPanX: v }))} />
                      <SliderRow label="Geser vertikal" value={design.photoPanY} unit="%" min={-50} max={50} onChange={(v) => setDesign((d) => ({ ...d, photoPanY: v }))} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <span className="text-xs text-muted-foreground">Warna lapisan</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['dark', 'light'] as const).map((tone) => (
                            <button
                              key={tone}
                              type="button"
                              onClick={() => setDesign((d) => ({ ...d, overlayTone: tone }))}
                              className={`h-8 rounded-md border text-xs ${
                                design.overlayTone === tone ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                              }`}
                            >
                              {tone === 'dark' ? 'Gelap' : 'Terang'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <SliderRow label="Kepekatan lapisan" value={design.overlayOpacity} unit="%" min={0} max={90} onChange={(v) => setDesign((d) => ({ ...d, overlayOpacity: v }))} />
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs text-muted-foreground">Area lapisan</span>
                      <div className="grid grid-cols-5 gap-1.5">
                        {([['full', 'Penuh'], ['top', 'Atas'], ['center', 'Tengah'], ['bottom', 'Bawah'], ['follow', 'Ikuti ayat']] as Array<[OverlayArea, string]>).map(([k, lbl]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setDesign((d) => ({ ...d, overlayArea: k }))}
                            className={`h-8 rounded-md border text-[11px] ${
                              design.overlayArea === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Verse position */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.versePosTitle}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {([['top', 'Atas'], ['center', 'Tengah'], ['bottom', 'Bawah']] as Array<[VerticalPos, string]>).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, verticalPos: val }))}
                      className={`h-9 rounded-lg border text-xs font-medium ${
                        design.verticalPos === val ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <SliderRow label="Geser atas / bawah" value={design.verticalNudge} unit="%" min={-25} max={25} onChange={(v) => setDesign((d) => ({ ...d, verticalNudge: v }))} />
              </div>

              {/* Arabic typography */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.arabicTitle}</h2>
                <AlignButtons value={design.arabicAlign} onChange={(v) => setDesign((d) => ({ ...d, arabicAlign: v }))} />
                <SliderRow label="Ukuran font" value={design.arabicSize} unit="px" min={40} max={120} onChange={(v) => setDesign((d) => ({ ...d, arabicSize: v }))} />
                <SliderRow label="Bayangan" value={design.arabicShadow} unit="%" min={0} max={100} onChange={(v) => setDesign((d) => ({ ...d, arabicShadow: v }))} />
                <SliderRow label="Margin samping" value={design.arabicMargin} unit="px" min={40} max={200} onChange={(v) => setDesign((d) => ({ ...d, arabicMargin: v }))} />
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="color" value={design.arabicColor} onChange={(e) => setDesign((d) => ({ ...d, arabicColor: e.target.value }))} className="size-6 cursor-pointer rounded border border-border" />
                  Warna teks Arab
                </label>
              </div>

              {/* Translation typography */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.translationTitle}</h2>
                <AlignButtons value={design.translationAlign} onChange={(v) => setDesign((d) => ({ ...d, translationAlign: v }))} />
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(TRANSLATION_FONTS) as TranslationFontKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, translationFont: key }))}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        design.translationFont === key ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                      }`}
                    >
                      {TRANSLATION_FONTS[key].label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {([300, 400, 600, 700] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, translationWeight: w }))}
                      className={`h-8 rounded-lg border text-xs ${
                        design.translationWeight === w ? 'border-primary bg-primary/10 font-semibold' : 'border-border hover:bg-accent'
                      }`}
                    >
                      {w === 300 ? 'Light' : w === 400 ? 'Regular' : w === 600 ? 'Semibold' : 'Bold'}
                    </button>
                  ))}
                </div>
                <SliderRow label="Ukuran font" value={design.translationSize} unit="px" min={22} max={64} onChange={(v) => setDesign((d) => ({ ...d, translationSize: v }))} />
                <SliderRow label="Margin samping" value={design.translationMargin} unit="px" min={40} max={200} onChange={(v) => setDesign((d) => ({ ...d, translationMargin: v }))} />
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="color" value={design.translationColor} onChange={(e) => setDesign((d) => ({ ...d, translationColor: e.target.value }))} className="size-6 cursor-pointer rounded border border-border" />
                  Warna terjemahan
                </label>
              </div>

              {/* Show & source */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.showSourceTitle}</h2>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={design.showTranslation} onChange={(e) => setDesign((d) => ({ ...d, showTranslation: e.target.checked }))} />
                    Terjemahan
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={design.showReference} onChange={(e) => setDesign((d) => ({ ...d, showReference: e.target.checked }))} />
                    Referensi surah
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={design.showSurahCalligraphy} onChange={(e) => setDesign((d) => ({ ...d, showSurahCalligraphy: e.target.checked }))} />
                    Kaligrafi nama surah
                  </label>
                </div>
                <SliderRow label="Geser footer sumber" value={design.footerNudge} unit="px" min={-120} max={120} onChange={(v) => setDesign((d) => ({ ...d, footerNudge: v }))} />
              </div>
            </div>
          )}

          {/* STEP 3: SOCIAL & LOGO */}
          {step === 'social' && (
            <div className="space-y-5">
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.socialTitle}</h2>

                <div className="space-y-1.5">
                  <label htmlFor="social-handle" className="text-xs font-medium text-muted-foreground">Nama akun</label>
                  <input
                    id="social-handle"
                    type="text"
                    value={design.socialHandle}
                    onChange={(e) => setDesign((d) => ({ ...d, socialHandle: e.target.value }))}
                    placeholder="@namaakun"
                    className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <p className="text-xs text-muted-foreground">Kosongkan untuk menyembunyikan nama akun.</p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Ikon yang ditampilkan</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SOCIAL_PLATFORMS.map((p) => {
                      const active = design.socialIcons.includes(p)
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => toggleSocialPlatform(p)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            active ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-accent'
                          }`}
                        >
                          {SOCIAL_META[p].label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {design.socialIcons.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-muted-foreground">Urutan ikon</div>
                    <ul className="space-y-1">
                      {design.socialIcons.map((p, idx) => (
                        <li key={p} className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-1.5 text-xs">
                          <span className="font-medium">{SOCIAL_META[p].label}</span>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => moveSocialIcon(idx, -1)} disabled={idx === 0} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">↑</button>
                            <button type="button" onClick={() => moveSocialIcon(idx, 1)} disabled={idx === design.socialIcons.length - 1} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">↓</button>
                            <button type="button" onClick={() => toggleSocialPlatform(p)} className="rounded border border-border px-2 py-0.5 text-destructive">✕</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Gaya ikon</div>
                  <div className="grid grid-cols-4 gap-2">
                    {([['round', 'Bulat'], ['outline', 'Garis'], ['brand', 'Warna asli'], ['icon', 'Ikon saja']] as Array<[SocialIconStyle, string]>).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDesign((d) => ({ ...d, socialIconStyle: k }))}
                        className={`h-8 rounded-lg border text-xs ${
                          design.socialIconStyle === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">Gaya tampilan akun</div>
                  <div className="grid grid-cols-2 gap-2">
                    {([['row', 'Nama + deret ikon'], ['each', 'Tiap ikon dengan nama']] as Array<[SocialDisplayStyle, string]>).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDesign((d) => ({ ...d, socialDisplayStyle: k }))}
                        className={`h-9 rounded-lg border text-xs ${
                          design.socialDisplayStyle === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <SliderRow label="Ukuran akun" value={design.socialScale} unit="%" min={60} max={150} onChange={(v) => setDesign((d) => ({ ...d, socialScale: v }))} />

                <div className="grid grid-cols-2 gap-2">
                  {([['below', 'Di bawah teks'], ['bottom', 'Di bagian bawah gambar']] as Array<[SocialPosition, string]>).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, socialPosition: k }))}
                      className={`h-9 rounded-lg border text-xs ${
                        design.socialPosition === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <SliderRow label="Geser sosmed atas / bawah" value={design.socialNudge} unit="px" min={-160} max={160} onChange={(v) => setDesign((d) => ({ ...d, socialNudge: v }))} />
              </div>

              {/* Logo above verse */}
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">{t.logoTitle}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {([['default', title], ['custom', 'Logo sendiri'], ['none', 'Tanpa logo']] as Array<[LogoMode, string]>).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDesign((d) => ({ ...d, logoMode: k }))}
                      className={`h-9 rounded-lg border text-xs font-medium ${
                        design.logoMode === k ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {design.logoMode === 'custom' && (
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent">
                    <ImageIcon className="size-3.5" />
                    {logoImage ? 'Ganti file logo (PNG)' : 'Pilih file logo (PNG)'}
                    <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                  </label>
                )}

                {design.logoMode !== 'none' && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {([['left', 'Kiri'], ['center', 'Tengah'], ['right', 'Kanan']] as Array<[LogoAlign, string]>).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setDesign((d) => ({ ...d, logoAlign: k }))}
                          className={`h-8 rounded-lg border text-xs ${
                            design.logoAlign === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <SliderRow label="Ukuran logo" value={design.logoSize} unit="px" min={48} max={220} onChange={(v) => setDesign((d) => ({ ...d, logoSize: v }))} />
                    <SliderRow label="Geser logo atas / bawah" value={design.logoNudge} unit="px" min={-40} max={220} onChange={(v) => setDesign((d) => ({ ...d, logoNudge: v }))} />
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Mobile floating mini preview */}
      {showMini && (
        <button
          type="button"
          onClick={() => previewBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          aria-label="Lihat pratinjau penuh"
          className="fixed right-3 bottom-3 z-40 overflow-hidden rounded-lg border border-border bg-card p-1 shadow-xl lg:hidden"
        >
          <canvas
            ref={miniCanvasRef}
            className="h-24 w-auto rounded"
            style={{ aspectRatio: `${ratioInfo.w} / ${ratioInfo.h}` }}
          />
        </button>
      )}

      {/* Curated verse picker modal */}
      {listOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-xl border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold">{t.chooseList} ({filteredCurated.length})</h3>
              <button type="button" onClick={() => setListOpen(false)} aria-label="Tutup" className="rounded p-1 hover:bg-accent">
                <X className="size-4" />
              </button>
            </div>
            <div className="divide-y divide-border overflow-y-auto">
              {filteredCurated.map((item) => {
                const sName = surahs.find((s) => s.n === item.surah)?.name ?? `Surah ${item.surah}`
                const ref = formatReferenceLabel(sName, item.surah, item.fromAyah, item.toAyah)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      applyRange(clampRange(item.surah, item.fromAyah, item.toAyah))
                      setListOpen(false)
                    }}
                    className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-accent"
                  >
                    <div>
                      <div className="text-sm font-medium">{item.title}</div>
                      <div className="text-xs text-muted-foreground">{ref}</div>
                    </div>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                      {CURATED_THEME_LABELS[item.theme][lang]}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <footer className="border-t border-border py-5 text-center text-xs text-muted-foreground">
        {t.footerNote} ({sourceCredit})
      </footer>
    </div>
  )
}

function AlignButtons({ value, onChange }: { value: TextAlign; onChange: (v: TextAlign) => void }) {
  const items: Array<[TextAlign, string]> = [
    ['right', 'Kanan'],
    ['center', 'Tengah'],
    ['left', 'Kiri'],
    ['justify', 'Rata'],
  ]
  return (
    <div className="grid grid-cols-4 gap-2">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          className={`h-8 rounded-lg border text-xs ${
            value === k ? 'border-primary bg-primary/10 font-semibold' : 'border-border hover:bg-accent'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function SliderRow({
  label,
  value,
  unit,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  unit: string
  min: number
  max: number
  onChange: (v: number) => void
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono">{value}{unit}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
    </div>
  )
}
