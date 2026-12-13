import type { WordRange } from '../lib/excerpt'
import { formatReferenceLabel, type VerseData } from '../lib/reference'
import { qcfFontFamily } from './qcf'
import {
  drawSocialIcon,
  type SocialDisplayStyle,
  type SocialIconStyle,
  type SocialPlatform,
} from './socialIcons'

export type AspectRatioKey = 'story' | 'portrait' | 'square' | 'landscape'
export type BackgroundPresetKey = 'mist' | 'cream' | 'green' | 'night' | 'gold' | 'dusk' | 'custom'
export type OverlayArea = 'full' | 'top' | 'center' | 'bottom' | 'follow'
export type TextAlign = 'right' | 'center' | 'left' | 'justify'
export type VerticalPos = 'top' | 'center' | 'bottom'
export type LogoMode = 'default' | 'custom' | 'none'
export type LogoAlign = 'left' | 'center' | 'right'
export type SocialPosition = 'below' | 'bottom'
export type TranslationFontKey = 'inter' | 'georgia' | 'system'

export const ASPECT_RATIOS: Record<AspectRatioKey, { label: string; hint: string; w: number; h: number }> = {
  story: { label: 'Story 9:16', hint: 'WA Status, Story, Reels', w: 1080, h: 1920 },
  portrait: { label: 'Portrait 4:5', hint: 'Feed Instagram', w: 1080, h: 1350 },
  square: { label: 'Square 1:1', hint: 'Feed IG/FB, WA', w: 1080, h: 1080 },
  landscape: { label: 'Landscape 16:9', hint: 'X, YouTube, slide', w: 1920, h: 1080 },
}

export type BackgroundPreset = {
  key: Exclude<BackgroundPresetKey, 'custom'>
  label: string
  stops: [string, string]
  defaultArabic: string
  defaultTranslation: string
  defaultAccent: string
  defaultFooter: string
}

export const BACKGROUND_PRESETS: readonly BackgroundPreset[] = [
  {
    key: 'mist',
    label: 'Kabut',
    stops: ['#edf1f4', '#d8e0e6'],
    defaultArabic: '#141a21',
    defaultTranslation: '#2c3642',
    defaultAccent: '#485a6e',
    defaultFooter: 'rgba(20, 26, 33, 0.55)',
  },
  {
    key: 'cream',
    label: 'Krem',
    stops: ['#fbf7ee', '#f0e4cd'],
    defaultArabic: '#1f1b16',
    defaultTranslation: '#40372d',
    defaultAccent: '#7d6238',
    defaultFooter: 'rgba(31, 27, 22, 0.52)',
  },
  {
    key: 'green',
    label: 'Hijau',
    stops: ['#103227', '#081d16'],
    defaultArabic: '#f8f5ec',
    defaultTranslation: '#dce7df',
    defaultAccent: '#c8b07a',
    defaultFooter: 'rgba(248, 245, 236, 0.55)',
  },
  {
    key: 'night',
    label: 'Malam',
    stops: ['#131826', '#090c14'],
    defaultArabic: '#f5f7fb',
    defaultTranslation: '#cfd7e6',
    defaultAccent: '#d9b973',
    defaultFooter: 'rgba(245, 247, 251, 0.52)',
  },
  {
    key: 'gold',
    label: 'Emas',
    stops: ['#3a2b14', '#1d1408'],
    defaultArabic: '#fff6de',
    defaultTranslation: '#ebdbb7',
    defaultAccent: '#f2c96b',
    defaultFooter: 'rgba(255, 246, 222, 0.55)',
  },
  {
    key: 'dusk',
    label: 'Senja',
    stops: ['#2a1f36', '#14101d'],
    defaultArabic: '#faf6ff',
    defaultTranslation: '#ddd2ea',
    defaultAccent: '#e6b88a',
    defaultFooter: 'rgba(250, 246, 255, 0.52)',
  },
]

export const TRANSLATION_FONTS: Record<TranslationFontKey, { label: string; css: string }> = {
  inter: { label: 'Sans (Inter)', css: '"Inter", system-ui, -apple-system, sans-serif' },
  georgia: { label: 'Serif (Georgia)', css: 'Georgia, "Times New Roman", serif' },
  system: { label: 'Sistem', css: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif' },
}

export type ImageDesign = {
  ratio: AspectRatioKey
  bgPreset: BackgroundPresetKey
  customBg: string
  // Photo background options (local only)
  photoZoom: number // 100..250 %
  photoPanX: number // -50..50 %
  photoPanY: number // -50..50 %
  overlayTone: 'dark' | 'light'
  overlayOpacity: number // 0..90 %
  overlayArea: OverlayArea
  // Verse position
  verticalPos: VerticalPos
  verticalNudge: number // -25..25 %
  // Arabic
  arabicAlign: TextAlign
  arabicSize: number // 40..120
  arabicColor: string
  arabicShadow: number // 0..100
  arabicMargin: number // 40..200
  // Translation
  translationAlign: TextAlign
  translationFont: TranslationFontKey
  translationWeight: 300 | 400 | 600 | 700
  translationSize: number // 22..64
  translationColor: string
  translationMargin: number // 40..200
  // Visibility & footer
  showTranslation: boolean
  showReference: boolean
  showSurahCalligraphy: boolean
  footerNudge: number // -120..120 px
  // Social media block (preserved when switching quick templates)
  socialHandle: string
  socialIcons: SocialPlatform[]
  socialIconStyle: SocialIconStyle
  socialDisplayStyle: SocialDisplayStyle
  socialScale: number // 60..150 %
  socialPosition: SocialPosition
  socialNudge: number // -160..160 px
  // Logo above verse (preserved when switching quick templates)
  logoMode: LogoMode
  logoAlign: LogoAlign
  logoSize: number // 48..220 px
  logoNudge: number // -40..220 px
}

export type QuickTemplate = {
  id: string
  name: string
  desc: string
  previewBg: string
  previewArabic: string
  previewTrans: string
  patch: Partial<ImageDesign>
}

export const QUICK_TEMPLATES: readonly QuickTemplate[] = [
  {
    id: 'night-mosque',
    name: 'Masjid Malam',
    desc: 'Teks di bawah, terjemahan emas rata kiri',
    previewBg: 'linear-gradient(160deg,#121c2e,#070b14)',
    previewArabic: '#ffffff',
    previewTrans: '#f0cc75',
    patch: {
      bgPreset: 'night',
      verticalPos: 'bottom',
      verticalNudge: -4,
      overlayTone: 'dark',
      overlayOpacity: 55,
      overlayArea: 'bottom',
      arabicAlign: 'right',
      arabicColor: '#ffffff',
      arabicShadow: 45,
      translationAlign: 'left',
      translationColor: '#f0cc75',
      translationWeight: 600,
      showSurahCalligraphy: false,
    },
  },
  {
    id: 'golden-mist',
    name: 'Kabut Emas',
    desc: 'Terjemahan kuning tebal, tengah bawah',
    previewBg: 'linear-gradient(160deg,#332512,#171006)',
    previewArabic: '#fffaf0',
    previewTrans: '#f7d154',
    patch: {
      bgPreset: 'gold',
      verticalPos: 'bottom',
      verticalNudge: -6,
      overlayTone: 'dark',
      overlayOpacity: 50,
      overlayArea: 'bottom',
      arabicAlign: 'center',
      arabicColor: '#fffaf0',
      arabicShadow: 40,
      translationAlign: 'center',
      translationColor: '#f7d154',
      translationWeight: 700,
      showSurahCalligraphy: false,
    },
  },
  {
    id: 'prayer-window',
    name: 'Jendela Doa',
    desc: 'Arab emas besar di bagian atas',
    previewBg: 'linear-gradient(160deg,#0f3025,#071913)',
    previewArabic: '#f2cf78',
    previewTrans: '#e5efe9',
    patch: {
      bgPreset: 'green',
      verticalPos: 'top',
      verticalNudge: 6,
      overlayTone: 'dark',
      overlayOpacity: 45,
      overlayArea: 'top',
      arabicAlign: 'center',
      arabicSize: 82,
      arabicColor: '#f2cf78',
      arabicShadow: 30,
      translationAlign: 'center',
      translationColor: '#e5efe9',
      translationWeight: 400,
      showSurahCalligraphy: false,
    },
  },
  {
    id: 'soft-morning',
    name: 'Pagi Lembut',
    desc: 'Latar terang, tipografi gelap elegan',
    previewBg: 'linear-gradient(160deg,#fbf7ee,#ece0c8)',
    previewArabic: '#1e1a15',
    previewTrans: '#40372c',
    patch: {
      bgPreset: 'cream',
      verticalPos: 'center',
      verticalNudge: 0,
      overlayTone: 'light',
      overlayOpacity: 62,
      overlayArea: 'full',
      arabicAlign: 'center',
      arabicColor: '#1e1a15',
      arabicShadow: 0,
      translationAlign: 'center',
      translationFont: 'georgia',
      translationColor: '#40372c',
      translationWeight: 400,
      showSurahCalligraphy: true,
    },
  },
  {
    id: 'classic-dusk',
    name: 'Senja Klasik',
    desc: 'Tengah, Arab bercahaya, terjemahan serif',
    previewBg: 'linear-gradient(160deg,#2a1f36,#120d1a)',
    previewArabic: '#ffffff',
    previewTrans: '#e2d7f0',
    patch: {
      bgPreset: 'dusk',
      verticalPos: 'center',
      verticalNudge: 0,
      overlayTone: 'dark',
      overlayOpacity: 50,
      overlayArea: 'follow',
      arabicAlign: 'center',
      arabicColor: '#ffffff',
      arabicShadow: 65,
      translationAlign: 'center',
      translationFont: 'georgia',
      translationColor: '#e2d7f0',
      translationWeight: 400,
      showSurahCalligraphy: true,
    },
  },
  {
    id: 'imam-reel',
    name: 'Imam Reel',
    desc: 'Gaya reel: Arab putih, terjemahan emas, kaligrafi surah',
    previewBg: 'linear-gradient(160deg,#1a1f2b,#0b0d12)',
    previewArabic: '#ffffff',
    previewTrans: '#f0ca6e',
    patch: {
      ratio: 'story',
      bgPreset: 'night',
      verticalPos: 'center',
      verticalNudge: 2,
      overlayTone: 'dark',
      overlayOpacity: 58,
      overlayArea: 'full',
      arabicAlign: 'center',
      arabicSize: 74,
      arabicColor: '#ffffff',
      arabicShadow: 55,
      translationAlign: 'center',
      translationFont: 'inter',
      translationColor: '#f0ca6e',
      translationWeight: 600,
      showSurahCalligraphy: true,
    },
  },
  {
    id: 'dusk-reel',
    name: 'Senja Reel',
    desc: 'Gaya tadabbur: Arab putih ringkas, terjemahan kecil di bawah',
    previewBg: 'linear-gradient(160deg,#302230,#140f17)',
    previewArabic: '#ffffff',
    previewTrans: '#e8e0ec',
    patch: {
      ratio: 'story',
      bgPreset: 'dusk',
      verticalPos: 'center',
      verticalNudge: 0,
      overlayTone: 'dark',
      overlayOpacity: 35,
      overlayArea: 'center',
      arabicAlign: 'center',
      arabicSize: 64,
      arabicColor: '#ffffff',
      arabicShadow: 50,
      translationAlign: 'center',
      translationFont: 'inter',
      translationSize: 32,
      translationColor: '#e8e0ec',
      translationWeight: 400,
      showSurahCalligraphy: false,
    },
  },
]

export function defaultDesign(): ImageDesign {
  const preset = BACKGROUND_PRESETS[2] // Hijau
  return {
    ratio: 'story',
    bgPreset: preset.key,
    customBg: '#103227',
    photoZoom: 100,
    photoPanX: 0,
    photoPanY: 0,
    overlayTone: 'dark',
    overlayOpacity: 48,
    overlayArea: 'full',
    verticalPos: 'center',
    verticalNudge: 0,
    arabicAlign: 'center',
    arabicSize: 72,
    arabicColor: preset.defaultArabic,
    arabicShadow: 0,
    arabicMargin: 90,
    translationAlign: 'center',
    translationFont: 'inter',
    translationWeight: 400,
    translationSize: 38,
    translationColor: preset.defaultTranslation,
    translationMargin: 90,
    showTranslation: true,
    showReference: true,
    showSurahCalligraphy: false,
    footerNudge: 0,
    socialHandle: '',
    socialIcons: ['instagram', 'youtube'],
    socialIconStyle: 'round',
    socialDisplayStyle: 'row',
    socialScale: 100,
    socialPosition: 'bottom',
    socialNudge: 0,
    logoMode: 'none',
    logoAlign: 'center',
    logoSize: 96,
    logoNudge: 0,
  }
}

export type RenderPayload = {
  surah: number
  surahName: string
  surahArabic: string
  from: number
  to: number
  verses: VerseData[]
  loadedQcfPages: Set<number>
  sourceCredit: string
  siteTitle: string
  design: ImageDesign
  bgImage: HTMLImageElement | null
  logoImage: HTMLImageElement | null
  arabicExcerpt: WordRange | null
  translationExcerpt: WordRange | null
  /** Optional 0..1 opacity applied only to the verse text block (for smooth video fades). */
  textOpacity?: number
}

type ArabicToken = {
  text: string
  fontFamily: string
  isQcf: boolean
}

function toArabicDigits(n: number): string {
  const digits = '٠١٢٣٤٥٦٧٨٩'
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d)
}

function buildArabicTokens(
  verses: VerseData[],
  loadedQcfPages: Set<number>,
  excerpt: WordRange | null,
): ArabicToken[] {
  const tokens: ArabicToken[] = []
  for (const v of verses) {
    const canUseQcf = v.w.length > 0 && v.w.every((w) => loadedQcfPages.has(w[1]))
    if (canUseQcf) {
      for (const w of v.w) {
        tokens.push({ text: w[0], fontFamily: qcfFontFamily(w[1]), isQcf: true })
      }
    } else {
      for (const word of v.u.split(/\s+/).filter(Boolean)) {
        tokens.push({ text: word, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif', isQcf: false })
      }
      tokens.push({ text: `﴿${toArabicDigits(v.a)}﴾`, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif', isQcf: false })
    }
  }
  if (!excerpt) return tokens
  return tokens.slice(excerpt.start, excerpt.end + 1)
}

function measureArabicLines(
  ctx: CanvasRenderingContext2D,
  tokens: ArabicToken[],
  fontSize: number,
  maxWidth: number,
): Array<{ tokens: ArabicToken[]; widths: number[]; spaceW: number; totalW: number }> {
  const spaceW = fontSize * 0.2
  const lines: Array<{ tokens: ArabicToken[]; widths: number[]; spaceW: number; totalW: number }> = []
  let curTokens: ArabicToken[] = []
  let curWidths: number[] = []
  let curW = 0

  for (const token of tokens) {
    ctx.font = `${fontSize}px "${token.fontFamily}", serif`
    const w = ctx.measureText(token.text).width
    const gap = curTokens.length > 0 ? spaceW : 0
    if (curTokens.length > 0 && curW + gap + w > maxWidth) {
      lines.push({ tokens: curTokens, widths: curWidths, spaceW, totalW: curW })
      curTokens = [token]
      curWidths = [w]
      curW = w
    } else {
      curTokens.push(token)
      curWidths.push(w)
      curW += gap + w
    }
  }
  if (curTokens.length > 0) {
    lines.push({ tokens: curTokens, widths: curWidths, spaceW, totalW: curW })
  }
  return lines
}

function wrapLatinText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines
}

function drawPhotoCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  zoomPct: number,
  panXPct: number,
  panYPct: number,
): void {
  const baseScale = Math.max(w / img.naturalWidth, h / img.naturalHeight)
  const scale = baseScale * (zoomPct / 100)
  const drawW = img.naturalWidth * scale
  const drawH = img.naturalHeight * scale
  const extraX = Math.max(0, drawW - w)
  const extraY = Math.max(0, drawH - h)
  const dx = (w - drawW) / 2 - (panXPct / 100) * extraX
  const dy = (h - drawH) / 2 - (panYPct / 100) * extraY
  ctx.drawImage(img, dx, dy, drawW, drawH)
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tone: 'dark' | 'light',
  opacityPct: number,
  area: OverlayArea,
  textTop: number,
  textBottom: number,
): void {
  if (opacityPct <= 0) return
  const alpha = opacityPct / 100
  const rgb = tone === 'light' ? '255, 255, 255' : '0, 0, 0'
  const solid = `rgba(${rgb}, ${alpha})`
  const clear = `rgba(${rgb}, 0)`

  ctx.save()
  if (area === 'full') {
    ctx.fillStyle = solid
    ctx.fillRect(0, 0, w, h)
  } else if (area === 'top') {
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.65)
    g.addColorStop(0, solid)
    g.addColorStop(0.65, `rgba(${rgb}, ${alpha * 0.6})`)
    g.addColorStop(1, clear)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  } else if (area === 'bottom') {
    const g = ctx.createLinearGradient(0, h * 0.35, 0, h)
    g.addColorStop(0, clear)
    g.addColorStop(0.35, `rgba(${rgb}, ${alpha * 0.6})`)
    g.addColorStop(1, solid)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  } else if (area === 'center') {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, clear)
    g.addColorStop(0.25, solid)
    g.addColorStop(0.75, solid)
    g.addColorStop(1, clear)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  } else {
    // follow verse band
    const pad = Math.round(h * 0.12)
    const y0 = Math.max(0, textTop - pad)
    const y1 = Math.min(h, textBottom + pad)
    const g = ctx.createLinearGradient(0, Math.max(0, y0 - pad), 0, Math.min(h, y1 + pad))
    g.addColorStop(0, clear)
    g.addColorStop(0.2, solid)
    g.addColorStop(0.8, solid)
    g.addColorStop(1, clear)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  ctx.restore()
}

export function renderImageToCanvas(canvas: HTMLCanvasElement, payload: RenderPayload): void {
  const {
    design,
    verses,
    loadedQcfPages,
    surah,
    surahName,
    surahArabic,
    from,
    to,
    sourceCredit,
    siteTitle,
    bgImage,
    logoImage,
    arabicExcerpt,
    translationExcerpt,
    textOpacity = 1,
  } = payload
  const verseAlpha = Math.max(0, Math.min(1, textOpacity))
  const { w, h } = ASPECT_RATIOS[design.ratio]
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // 1. Background (photo or preset/solid)
  const preset = BACKGROUND_PRESETS.find((p) => p.key === design.bgPreset)
  if (bgImage && bgImage.complete && bgImage.naturalWidth > 0) {
    drawPhotoCover(ctx, bgImage, w, h, design.photoZoom, design.photoPanX, design.photoPanY)
  } else if (preset) {
    const grad = ctx.createLinearGradient(0, 0, w * 0.35, h)
    grad.addColorStop(0, preset.stops[0])
    grad.addColorStop(1, preset.stops[1])
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    const glow = ctx.createRadialGradient(w * 0.5, h * 0.35, 0, w * 0.5, h * 0.35, Math.max(w, h) * 0.65)
    glow.addColorStop(0, 'rgba(255,255,255,0.06)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  } else {
    ctx.fillStyle = design.customBg || '#103227'
    ctx.fillRect(0, 0, w, h)
  }

  // 2. Measure & auto-shrink text block
  const safeTop = Math.round(h * (design.logoMode !== 'none' ? 0.14 : 0.09))
  const safeBottom = Math.round(h * (design.socialHandle.trim() || design.socialIcons.length ? 0.15 : 0.11))
  const availableH = h - safeTop - safeBottom
  const arabicMaxW = Math.max(240, w - design.arabicMargin * 2)
  const transMaxW = Math.max(240, w - design.translationMargin * 2)

  const arabicTokens = buildArabicTokens(verses, loadedQcfPages, arabicExcerpt)
  const fullTranslationWords = verses
    .map((v) => (verses.length > 1 ? `(${v.a}) ${v.t}` : v.t))
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const translationText = translationExcerpt
    ? fullTranslationWords.slice(translationExcerpt.start, translationExcerpt.end + 1).join(' ')
    : fullTranslationWords.join(' ')
  const refLabel = formatReferenceLabel(surahName, surah, from, to)
  const transFontCss = TRANSLATION_FONTS[design.translationFont].css

  let scale = 1
  let arabicSize = design.arabicSize
  let transSize = design.translationSize
  let arabicLines = measureArabicLines(ctx, arabicTokens, arabicSize, arabicMaxW)
  let transLines: string[] = []
  let arabicLineH = arabicSize * 1.72
  let transLineH = transSize * 1.55
  let refSize = Math.round(Math.max(24, transSize * 0.72))
  let calSize = Math.round(Math.max(40, arabicSize * 0.78))
  let totalH = 0

  for (let attempt = 0; attempt < 12; attempt++) {
    arabicSize = Math.max(28, Math.round(design.arabicSize * scale))
    transSize = Math.max(20, Math.round(design.translationSize * scale))
    refSize = Math.max(20, Math.round(transSize * 0.74))
    calSize = Math.max(32, Math.round(arabicSize * 0.76))
    arabicLineH = arabicSize * 1.72
    transLineH = transSize * 1.55

    arabicLines = measureArabicLines(ctx, arabicTokens, arabicSize, arabicMaxW)
    if (design.showTranslation && translationText) {
      ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
      transLines = wrapLatinText(ctx, translationText, transMaxW)
    } else {
      transLines = []
    }

    const calH = design.showSurahCalligraphy ? calSize * 1.5 : 0
    const arabicH = arabicLines.length * arabicLineH
    const transGap = transLines.length > 0 ? Math.round(arabicSize * 0.55) : 0
    const transH = transLines.length * transLineH
    const refGap = design.showReference ? Math.round(transSize * 0.85) : 0
    const refH = design.showReference ? refSize * 1.4 : 0
    totalH = calH + arabicH + transGap + transH + refGap + refH

    if (totalH <= availableH || scale <= 0.45) break
    scale *= 0.9
  }

  let startY = safeTop
  if (design.verticalPos === 'center') {
    startY = safeTop + Math.max(0, (availableH - totalH) / 2)
  } else if (design.verticalPos === 'bottom') {
    startY = safeTop + Math.max(0, availableH - totalH)
  }
  startY += (design.verticalNudge / 100) * h
  startY = Math.max(safeTop * 0.55, Math.min(h - safeBottom - totalH * 0.5, startY))

  // Photo overlay (drawn after knowing verse band so `follow` works accurately)
  if (bgImage && bgImage.complete && bgImage.naturalWidth > 0) {
    drawOverlay(ctx, w, h, design.overlayTone, design.overlayOpacity, design.overlayArea, startY, startY + totalH)
  }

  // 3. Logo above verse (independent of verse position)
  if (design.logoMode !== 'none') {
    const logoY = Math.max(24, 58 + design.logoNudge)
    const boxSize = design.logoSize
    const logoX =
      design.logoAlign === 'left'
        ? design.arabicMargin
        : design.logoAlign === 'right'
          ? w - design.arabicMargin - boxSize
          : (w - boxSize) / 2

    ctx.save()
    if (design.logoMode === 'custom' && logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
      const ratio = logoImage.naturalWidth / logoImage.naturalHeight
      const drawH = boxSize
      const drawW = Math.min(w * 0.45, drawH * ratio)
      const lx =
        design.logoAlign === 'left'
          ? design.arabicMargin
          : design.logoAlign === 'right'
            ? w - design.arabicMargin - drawW
            : (w - drawW) / 2
      ctx.drawImage(logoImage, lx, logoY, drawW, drawH)
    } else if (design.logoMode === 'default') {
      const pillH = Math.round(boxSize * 0.52)
      const fontSize = Math.round(pillH * 0.52)
      ctx.font = `700 ${fontSize}px ${transFontCss}`
      const label = siteTitle || 'SebarAyat'
      const textW = ctx.measureText(label).width
      const pillW = textW + pillH * 1.1
      const px =
        design.logoAlign === 'left'
          ? design.arabicMargin
          : design.logoAlign === 'right'
            ? w - design.arabicMargin - pillW
            : (w - pillW) / 2
      ctx.fillStyle = design.arabicColor
      ctx.globalAlpha = 0.14
      ctx.beginPath()
      ctx.roundRect(px, logoY, pillW, pillH, pillH / 2)
      ctx.fill()
      ctx.globalAlpha = 0.92
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, px + pillW / 2, logoY + pillH / 2 + 1)
    }
    ctx.restore()
  }

  let y = startY

  // 4. Surah name calligraphy (optional)
  if (design.showSurahCalligraphy && surahArabic) {
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.arabicColor
    ctx.globalAlpha = 0.92 * verseAlpha
    ctx.font = `${calSize}px "Amiri", "Traditional Arabic", "Geeza Pro", serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(`سُورَةُ ${surahArabic}`, w / 2, y + calSize * 0.55)
    ctx.restore()
    y += calSize * 1.45
  }

  // 5. Arabic lines
  ctx.save()
  ctx.fillStyle = design.arabicColor
  ctx.globalAlpha = verseAlpha
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  if (design.arabicShadow > 0) {
    ctx.shadowColor = `rgba(0, 0, 0, ${(design.arabicShadow / 100) * 0.78})`
    ctx.shadowBlur = Math.round((design.arabicShadow / 100) * 26)
    ctx.shadowOffsetY = Math.round((design.arabicShadow / 100) * 6)
  }

  y += arabicLineH / 2
  for (let i = 0; i < arabicLines.length; i++) {
    const line = arabicLines[i]
    const isLast = i === arabicLines.length - 1
    let gap = line.spaceW
    if (design.arabicAlign === 'justify' && !isLast && line.tokens.length > 1) {
      gap = line.spaceW + (arabicMaxW - line.totalW) / (line.tokens.length - 1)
    }
    const lineW =
      design.arabicAlign === 'justify' && !isLast && line.tokens.length > 1 ? arabicMaxW : line.totalW

    let cursorX = w - design.arabicMargin
    if (design.arabicAlign === 'center') cursorX = w / 2 + lineW / 2
    else if (design.arabicAlign === 'left') cursorX = design.arabicMargin + lineW

    for (let j = 0; j < line.tokens.length; j++) {
      const tok = line.tokens[j]
      ctx.font = `${arabicSize}px "${tok.fontFamily}", serif`
      ctx.fillText(tok.text, cursorX, y)
      cursorX -= line.widths[j] + gap
    }
    y += arabicLineH
  }
  ctx.restore()

  // 6. Translation
  if (transLines.length > 0) {
    y += Math.round(arabicSize * 0.3)
    ctx.save()
    ctx.fillStyle = design.translationColor
    ctx.globalAlpha = verseAlpha
    ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    const align = design.translationAlign === 'justify' ? 'left' : design.translationAlign
    ctx.textAlign = align
    const transX =
      align === 'center' ? w / 2 : align === 'right' ? w - design.translationMargin : design.translationMargin
    for (const line of transLines) {
      ctx.fillText(line, transX, y)
      y += transLineH
    }
    ctx.restore()
  }

  // 7. Reference
  if (design.showReference) {
    y += Math.round(transSize * 0.5)
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.translationColor
    ctx.globalAlpha = (preset ? 0.95 : 0.8) * verseAlpha
    ctx.font = `600 ${refSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    const align = design.translationAlign === 'justify' ? 'center' : design.translationAlign
    ctx.textAlign = align
    const refX =
      align === 'center' ? w / 2 : align === 'right' ? w - design.translationMargin : design.translationMargin
    ctx.fillText(refLabel, refX, y)
    ctx.restore()
    y += refSize * 1.4
  }

  // 8. Social media block (never overlaps required source footer)
  const footerY = Math.max(h * 0.78, Math.min(h - 28, h - 48 + design.footerNudge))
  const handle = design.socialHandle.trim()
  const icons = design.socialIcons
  if (handle || icons.length > 0) {
    const sScale = design.socialScale / 100
    const iconSize = Math.round(34 * sScale)
    const textSize = Math.round(25 * sScale)
    const iconGap = Math.round(12 * sScale)
    const baseSocialY =
      design.socialPosition === 'below'
        ? Math.min(footerY - 64, y + Math.round(36 * sScale))
        : footerY - Math.round(74 * sScale)
    const socialY = Math.max(safeTop, Math.min(footerY - 46, baseSocialY + design.socialNudge))
    const fg = design.translationColor

    ctx.save()
    ctx.font = `600 ${textSize}px ${transFontCss}`
    ctx.fillStyle = fg
    ctx.textBaseline = 'middle'

    if (design.socialDisplayStyle === 'each' && icons.length > 0 && handle) {
      const handleW = ctx.measureText(handle).width
      const itemW = iconSize + 8 * sScale + handleW
      const itemGap = 24 * sScale
      const totalW = icons.length * itemW + (icons.length - 1) * itemGap
      let x = (w - totalW) / 2
      ctx.textAlign = 'left'
      for (const p of icons) {
        drawSocialIcon(ctx, p, x + iconSize / 2, socialY, iconSize, design.socialIconStyle, fg)
        ctx.fillText(handle, x + iconSize + 8 * sScale, socialY + 1)
        x += itemW + itemGap
      }
    } else {
      const iconsW = icons.length > 0 ? icons.length * iconSize + (icons.length - 1) * iconGap : 0
      const handleW = handle ? ctx.measureText(handle).width : 0
      const between = iconsW > 0 && handleW > 0 ? 16 * sScale : 0
      const totalW = iconsW + between + handleW
      let x = (w - totalW) / 2
      for (const p of icons) {
        drawSocialIcon(ctx, p, x + iconSize / 2, socialY, iconSize, design.socialIconStyle, fg)
        x += iconSize + iconGap
      }
      if (handle) {
        ctx.textAlign = 'left'
        ctx.fillText(handle, x + (iconsW > 0 ? between - iconGap : 0), socialY + 1)
      }
    }
    ctx.restore()
  }

  // 9. Required source credit footer
  if (sourceCredit.trim()) {
    ctx.save()
    ctx.fillStyle = bgImage ? (design.overlayTone === 'light' ? 'rgba(20,26,33,0.62)' : 'rgba(255,255,255,0.62)') : preset ? preset.defaultFooter : design.translationColor
    ctx.globalAlpha = bgImage || preset ? 1 : 0.55
    const footerSize = Math.round(Math.max(20, w * 0.021))
    ctx.font = `500 ${footerSize}px ${transFontCss}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(sourceCredit.trim(), w / 2, footerY)
    ctx.restore()
  }
}
