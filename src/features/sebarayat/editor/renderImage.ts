import { formatReferenceLabel, type VerseData } from '../lib/reference'
import { qcfFontFamily } from './qcf'

export type AspectRatioKey = 'story' | 'portrait' | 'square' | 'landscape'
export type BackgroundPresetKey = 'mist' | 'cream' | 'green' | 'night' | 'gold' | 'dusk' | 'custom'
export type TextAlign = 'right' | 'center' | 'left' | 'justify'
export type VerticalPos = 'top' | 'center' | 'bottom'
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
  verticalPos: VerticalPos
  verticalNudge: number // -25..25 %
  arabicAlign: TextAlign
  arabicSize: number // 40..120
  arabicColor: string
  arabicShadow: number // 0..100
  arabicMargin: number // 40..200
  translationAlign: TextAlign
  translationFont: TranslationFontKey
  translationWeight: 300 | 400 | 600 | 700
  translationSize: number // 24..64
  translationColor: string
  translationMargin: number // 40..200
  showTranslation: boolean
  showReference: boolean
  footerNudge: number // -120..120 px
}

export function defaultDesign(): ImageDesign {
  const preset = BACKGROUND_PRESETS[2] // Hijau
  return {
    ratio: 'story',
    bgPreset: preset.key,
    customBg: '#103227',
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
    footerNudge: 0,
  }
}

export type RenderPayload = {
  surah: number
  surahName: string
  from: number
  to: number
  verses: VerseData[]
  loadedQcfPages: Set<number>
  sourceCredit: string
  design: ImageDesign
}

type ArabicToken = {
  text: string
  fontFamily: string
  isQcf: boolean
}

function buildArabicTokens(verses: VerseData[], loadedQcfPages: Set<number>): ArabicToken[] {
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
  return tokens
}

function toArabicDigits(n: number): string {
  const digits = '٠١٢٣٤٥٦٧٨٩'
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d)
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

export function renderImageToCanvas(canvas: HTMLCanvasElement, payload: RenderPayload): void {
  const { design, verses, loadedQcfPages, surah, surahName, from, to, sourceCredit } = payload
  const { w, h } = ASPECT_RATIOS[design.ratio]
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // 1. Background
  const preset = BACKGROUND_PRESETS.find((p) => p.key === design.bgPreset)
  if (preset) {
    const grad = ctx.createLinearGradient(0, 0, w * 0.35, h)
    grad.addColorStop(0, preset.stops[0])
    grad.addColorStop(1, preset.stops[1])
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // Subtle radial glow for depth
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.35, 0, w * 0.5, h * 0.35, Math.max(w, h) * 0.65)
    glow.addColorStop(0, 'rgba(255,255,255,0.06)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  } else {
    ctx.fillStyle = design.customBg || '#103227'
    ctx.fillRect(0, 0, w, h)
  }

  // 2. Measure & auto-shrink text block to fit inside safe vertical area
  const safeTop = Math.round(h * 0.09)
  const safeBottom = Math.round(h * 0.11)
  const availableH = h - safeTop - safeBottom
  const arabicMaxW = Math.max(240, w - design.arabicMargin * 2)
  const transMaxW = Math.max(240, w - design.translationMargin * 2)

  const arabicTokens = buildArabicTokens(verses, loadedQcfPages)
  const translationText = verses
    .map((v) => (verses.length > 1 ? `(${v.a}) ${v.t}` : v.t))
    .join(' ')
    .trim()
  const refLabel = formatReferenceLabel(surahName, surah, from, to)
  const transFontCss = TRANSLATION_FONTS[design.translationFont].css

  let scale = 1
  let arabicSize = design.arabicSize
  let transSize = design.translationSize
  let arabicLines = measureArabicLines(ctx, arabicTokens, arabicSize, arabicMaxW)
  let transLines: string[] = []
  let arabicLineH = arabicSize * 1.7
  let transLineH = transSize * 1.55
  let refSize = Math.round(Math.max(24, transSize * 0.72))
  let totalH = 0

  for (let attempt = 0; attempt < 12; attempt++) {
    arabicSize = Math.max(28, Math.round(design.arabicSize * scale))
    transSize = Math.max(20, Math.round(design.translationSize * scale))
    refSize = Math.max(20, Math.round(transSize * 0.74))
    arabicLineH = arabicSize * 1.72
    transLineH = transSize * 1.55

    arabicLines = measureArabicLines(ctx, arabicTokens, arabicSize, arabicMaxW)
    if (design.showTranslation && translationText) {
      ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
      transLines = wrapLatinText(ctx, translationText, transMaxW)
    } else {
      transLines = []
    }

    const arabicH = arabicLines.length * arabicLineH
    const transGap = transLines.length > 0 ? Math.round(arabicSize * 0.55) : 0
    const transH = transLines.length * transLineH
    const refGap = design.showReference ? Math.round(transSize * 0.9) : 0
    const refH = design.showReference ? refSize * 1.4 : 0
    totalH = arabicH + transGap + transH + refGap + refH

    if (totalH <= availableH || scale <= 0.45) break
    scale *= 0.9
  }

  // 3. Vertical anchor
  let startY = safeTop
  if (design.verticalPos === 'center') {
    startY = safeTop + Math.max(0, (availableH - totalH) / 2)
  } else if (design.verticalPos === 'bottom') {
    startY = safeTop + Math.max(0, availableH - totalH)
  }
  startY += (design.verticalNudge / 100) * h
  startY = Math.max(safeTop * 0.6, Math.min(h - safeBottom - totalH * 0.5, startY))

  // 4. Draw Arabic lines (RTL token-by-token so mixed QCF pages work cleanly)
  ctx.save()
  ctx.fillStyle = design.arabicColor
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  if (design.arabicShadow > 0) {
    ctx.shadowColor = `rgba(0, 0, 0, ${(design.arabicShadow / 100) * 0.75})`
    ctx.shadowBlur = Math.round((design.arabicShadow / 100) * 24)
    ctx.shadowOffsetY = Math.round((design.arabicShadow / 100) * 6)
  }

  let y = startY + arabicLineH / 2
  for (let i = 0; i < arabicLines.length; i++) {
    const line = arabicLines[i]
    const isLast = i === arabicLines.length - 1
    let gap = line.spaceW
    if (design.arabicAlign === 'justify' && !isLast && line.tokens.length > 1) {
      const extra = arabicMaxW - line.totalW
      gap = line.spaceW + extra / (line.tokens.length - 1)
    }

    const lineW =
      design.arabicAlign === 'justify' && !isLast && line.tokens.length > 1
        ? arabicMaxW
        : line.totalW

    let cursorX = w - design.arabicMargin // right-aligned default
    if (design.arabicAlign === 'center') {
      cursorX = w / 2 + lineW / 2
    } else if (design.arabicAlign === 'left') {
      cursorX = design.arabicMargin + lineW
    }

    for (let j = 0; j < line.tokens.length; j++) {
      const tok = line.tokens[j]
      ctx.font = `${arabicSize}px "${tok.fontFamily}", serif`
      ctx.fillText(tok.text, cursorX, y)
      cursorX -= line.widths[j] + gap
    }
    y += arabicLineH
  }
  ctx.restore()

  // 5. Draw translation
  if (transLines.length > 0) {
    y += Math.round(arabicSize * 0.3)
    ctx.save()
    ctx.fillStyle = design.translationColor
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

  // 6. Draw surah reference
  if (design.showReference) {
    y += Math.round(transSize * 0.55)
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.translationColor
    ctx.globalAlpha = preset ? 0.95 : 0.78
    ctx.font = `600 ${refSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    const align = design.translationAlign === 'justify' ? 'center' : design.translationAlign
    ctx.textAlign = align
    const refX =
      align === 'center' ? w / 2 : align === 'right' ? w - design.translationMargin : design.translationMargin
    ctx.fillText(refLabel, refX, y)
    ctx.restore()
  }

  // 7. Required source credit footer
  if (sourceCredit.trim()) {
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultFooter : design.translationColor
    ctx.globalAlpha = preset ? 1 : 0.55
    const footerSize = Math.round(Math.max(20, w * 0.021))
    ctx.font = `500 ${footerSize}px ${transFontCss}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const footerY = Math.max(h * 0.75, Math.min(h - 28, h - 54 + design.footerNudge))
    ctx.fillText(sourceCredit.trim(), w / 2, footerY)
    ctx.restore()
  }
}
