/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, Copy, Download, Moon, Palette, Sun } from 'lucide-react'
import { usePublicSettings, useSiteTitle } from '@/ui/site'
import { useTheme } from '@/ui/theme'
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
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  defaultDesign,
  renderImageToCanvas,
  TRANSLATION_FONTS,
  type AspectRatioKey,
  type ImageDesign,
  type TextAlign,
  type TranslationFontKey,
  type VerticalPos,
} from '../../editor/renderImage'
import { DEFAULT_QCF_FONT_BASE_URL, DEFAULT_SOURCE_CREDIT } from '../../settings'

const QUICK_PICKS: ReadonlyArray<{ label: string; ref: string }> = [
  { label: 'Ali Imran 3:185', ref: '3:185' },
  { label: 'Ayat Kursi 2:255', ref: '2:255' },
  { label: 'Al-Insyirah 94:5–6', ref: '94:5-6' },
  { label: 'Doa Ashabul Kahfi 18:10', ref: '18:10' },
  { label: 'Al-Asr 103:1–3', ref: '103:1-3' },
]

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

  const [step, setStep] = useState<'verses' | 'look'>('verses')
  const [surahs, setSurahs] = useState<SurahMeta[]>([])
  const [range, setRange] = useState<VerseRange>(() =>
    parseQueryReference(typeof window !== 'undefined' ? window.location.search : ''),
  )
  const [refInput, setRefInput] = useState('')
  const [refNote, setRefNote] = useState<string | null>(null)
  const [surahData, setSurahData] = useState<SurahData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadedPages, setLoadedPages] = useState<Set<number>>(() => new Set())
  const [fontLoading, setFontLoading] = useState(false)
  const [design, setDesign] = useState<ImageDesign>(() => defaultDesign())
  const [copied, setCopied] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  // Load 114-surah index once
  useEffect(() => {
    let active = true
    fetch('/data/surahs.json')
      .then((r) => (r.ok ? (r.json() as Promise<SurahMeta[]>) : Promise.reject(new Error('HTTP ' + r.status))))
      .then((list) => {
        if (active) setSurahs(list)
      })
      .catch(() => {
        if (active) setLoadError('Daftar surah gagal dimuat. Periksa koneksi lalu muat ulang.')
      })
    return () => { active = false }
  }, [])

  // Sync URL query when range changes
  useEffect(() => {
    const next = buildQueryString(range)
    if (window.location.search !== next) {
      window.history.replaceState(null, '', `${window.location.pathname}${next}`)
    }
  }, [range])

  // Fetch selected surah JSON
  useEffect(() => {
    let active = true
    setLoadError(null)
    fetchSurah(range.surah)
      .then((data) => {
        if (active) setSurahData(data)
      })
      .catch(() => {
        if (active) setLoadError('Data ayat gagal dimuat. Coba lagi beberapa saat.')
      })
    return () => { active = false }
  }, [range.surah])

  const selectedVerses = useMemo(() => {
    if (!surahData || surahData.s !== range.surah) return []
    return surahData.verses.filter((v) => v.a >= range.from && v.a <= range.to)
  }, [surahData, range])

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

  // Render canvas whenever data, fonts, or design changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !surahData || selectedVerses.length === 0) return
    renderImageToCanvas(canvas, {
      surah: range.surah,
      surahName: surahData.name,
      from: range.from,
      to: range.to,
      verses: selectedVerses,
      loadedQcfPages: loadedPages,
      sourceCredit,
      design,
    })
  }, [surahData, selectedVerses, loadedPages, range, sourceCredit, design])

  const currentSurahMeta = surahs.find((s) => s.n === range.surah)
  const maxAyah = currentSurahMeta?.count ?? surahData?.verses.length ?? 286
  const ratioInfo = ASPECT_RATIOS[design.ratio]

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

  function handleDownloadPng() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ayahPart = range.from === range.to ? String(range.from) : `${range.from}-${range.to}`
    const link = document.createElement('a')
    link.download = `sebarayat-${range.surah}-${ayahPart}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  async function handleCopyCaption() {
    if (!surahData || selectedVerses.length === 0) return
    const arabic = selectedVerses.map((v) => v.u).join(' ')
    const trans = selectedVerses.map((v) => (selectedVerses.length > 1 ? `(${v.a}) ${v.t}` : v.t)).join(' ')
    const ref = formatReferenceLabel(surahData.name, range.surah, range.from, range.to)
    const text = `${arabic}\n\n"${trans}"\n— ${ref}\n${window.location.href}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard blocked */
    }
  }

  function selectPreset(key: (typeof BACKGROUND_PRESETS)[number]['key']) {
    const preset = BACKGROUND_PRESETS.find((p) => p.key === key)
    if (!preset) return
    setDesign((d) => ({
      ...d,
      bgPreset: key,
      arabicColor: preset.defaultArabic,
      translationColor: preset.defaultTranslation,
    }))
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
              <p className="text-xs text-muted-foreground">Bagikan nasihat Al-Qur’an dalam satu gambar.</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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

          <div className="flex items-center justify-center rounded-xl border border-border bg-muted/40 p-3">
            <canvas
              ref={canvasRef}
              aria-label={surahData ? `Pratinjau gambar ${formatReferenceLabel(surahData.name, range.surah, range.from, range.to)}` : 'Pratinjau gambar ayat'}
              className="max-h-[68vh] w-auto max-w-full rounded-lg shadow-md"
              style={{ aspectRatio: `${ratioInfo.w} / ${ratioInfo.h}` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{ratioInfo.label} ({ratioInfo.w}×{ratioInfo.h})</span>
            <span>{fontLoading ? 'Memuat font Mushaf…' : 'Mushaf Madinah (QCF v2)'}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={selectedVerses.length === 0}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:opacity-95 disabled:opacity-50"
            >
              <Download className="size-4" />
              Unduh PNG
            </button>
            <button
              type="button"
              onClick={handleCopyCaption}
              disabled={selectedVerses.length === 0}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-accent disabled:opacity-50"
            >
              {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              {copied ? 'Tersalin' : 'Salin teks'}
            </button>
          </div>
        </section>

        {/* Right: 2-step controls */}
        <section className="space-y-5">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setStep('verses')}
              className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
                step === 'verses' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BookOpen className="size-4" />
              1. Ayat
            </button>
            <button
              type="button"
              onClick={() => setStep('look')}
              className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
                step === 'look' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Palette className="size-4" />
              2. Tampilan
            </button>
          </div>

          {step === 'verses' ? (
            <div className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5">
              {/* Quick reference form */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Ketik referensi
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
                    Buka
                  </button>
                </form>
                <p className="text-xs text-muted-foreground">
                  Contoh: 2:255 (satu ayat) atau 94:5-6 (maks. {MAX_IMAGE_VERSES} ayat).
                </p>
                {refNote && <p className="text-xs text-amber-600 dark:text-amber-400">{refNote}</p>}
              </div>

              {/* Surah & ayah selectors */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-3">
                  <label htmlFor="surah-select" className="text-xs font-medium text-muted-foreground">Surah</label>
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
                  <label htmlFor="from-ayah" className="text-xs font-medium text-muted-foreground">Dari ayat</label>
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
                  <label htmlFor="to-ayah" className="text-xs font-medium text-muted-foreground">Sampai ayat</label>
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
                    Satu ayat saja
                  </button>
                </div>
              </div>

              {/* Quick picks */}
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pilihan cepat</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_PICKS.map((item) => (
                    <button
                      key={item.ref}
                      type="button"
                      onClick={() => {
                        const parsed = parseReference(item.ref)
                        if (parsed) applyRange(parsed)
                      }}
                      className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Size & background */}
              <div className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Ukuran &amp; latar belakang</h2>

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
                  <div className="text-xs font-medium text-muted-foreground">Warna latar</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {BACKGROUND_PRESETS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        title={p.label}
                        aria-label={`Latar ${p.label}`}
                        onClick={() => selectPreset(p.key)}
                        className={`h-9 w-12 rounded-lg border-2 transition ${
                          design.bgPreset === p.key ? 'border-primary scale-105' : 'border-border'
                        }`}
                        style={{ background: `linear-gradient(135deg, ${p.stops[0]}, ${p.stops[1]})` }}
                      />
                    ))}
                    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs">
                      <input
                        type="color"
                        value={design.customBg}
                        onChange={(e) => setDesign((d) => ({ ...d, bgPreset: 'custom', customBg: e.target.value }))}
                        className="size-5 cursor-pointer border-0 bg-transparent p-0"
                      />
                      Kustom
                    </label>
                  </div>
                </div>
              </div>

              {/* Verse position */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Posisi ayat</h2>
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
                <SliderRow
                  label="Geser atas / bawah"
                  value={design.verticalNudge}
                  unit="%"
                  min={-25}
                  max={25}
                  onChange={(v) => setDesign((d) => ({ ...d, verticalNudge: v }))}
                />
              </div>

              {/* Arabic typography */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Teks Arab · Mushaf Madinah</h2>
                <AlignButtons
                  value={design.arabicAlign}
                  onChange={(v) => setDesign((d) => ({ ...d, arabicAlign: v }))}
                />
                <SliderRow
                  label="Ukuran font"
                  value={design.arabicSize}
                  unit="px"
                  min={40}
                  max={120}
                  onChange={(v) => setDesign((d) => ({ ...d, arabicSize: v }))}
                />
                <SliderRow
                  label="Bayangan"
                  value={design.arabicShadow}
                  unit="%"
                  min={0}
                  max={100}
                  onChange={(v) => setDesign((d) => ({ ...d, arabicShadow: v }))}
                />
                <SliderRow
                  label="Margin samping"
                  value={design.arabicMargin}
                  unit="px"
                  min={40}
                  max={200}
                  onChange={(v) => setDesign((d) => ({ ...d, arabicMargin: v }))}
                />
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="color"
                    value={design.arabicColor}
                    onChange={(e) => setDesign((d) => ({ ...d, arabicColor: e.target.value }))}
                    className="size-6 cursor-pointer rounded border border-border"
                  />
                  Warna teks Arab
                </label>
              </div>

              {/* Translation typography */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Terjemahan · Kemenag RI</h2>
                <AlignButtons
                  value={design.translationAlign}
                  onChange={(v) => setDesign((d) => ({ ...d, translationAlign: v }))}
                />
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
                <SliderRow
                  label="Ukuran font"
                  value={design.translationSize}
                  unit="px"
                  min={22}
                  max={64}
                  onChange={(v) => setDesign((d) => ({ ...d, translationSize: v }))}
                />
                <SliderRow
                  label="Margin samping"
                  value={design.translationMargin}
                  unit="px"
                  min={40}
                  max={200}
                  onChange={(v) => setDesign((d) => ({ ...d, translationMargin: v }))}
                />
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="color"
                    value={design.translationColor}
                    onChange={(e) => setDesign((d) => ({ ...d, translationColor: e.target.value }))}
                    className="size-6 cursor-pointer rounded border border-border"
                  />
                  Warna terjemahan
                </label>
              </div>

              {/* Show & source */}
              <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h2 className="text-sm font-semibold">Tampilkan &amp; sumber</h2>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={design.showTranslation}
                      onChange={(e) => setDesign((d) => ({ ...d, showTranslation: e.target.checked }))}
                    />
                    Terjemahan
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={design.showReference}
                      onChange={(e) => setDesign((d) => ({ ...d, showReference: e.target.checked }))}
                    />
                    Referensi surah
                  </label>
                </div>
                <SliderRow
                  label="Geser footer sumber"
                  value={design.footerNudge}
                  unit="px"
                  min={-120}
                  max={120}
                  onChange={(v) => setDesign((d) => ({ ...d, footerNudge: v }))}
                />
                <p className="text-xs text-muted-foreground">
                  Kredit sumber (“{sourceCredit}”) selalu tampil di setiap gambar; hanya posisinya yang bisa digeser.
                </p>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-border py-5 text-center text-xs text-muted-foreground">
        Font Arab: Mushaf Madinah (QCF v2, KFGQPC). Terjemahan: {sourceCredit}. Gambar dibuat langsung di perangkat Anda.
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
