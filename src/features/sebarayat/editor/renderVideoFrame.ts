import {
  resolvePlaybackFrame,
  type PhraseSlice,
  type WordTiming,
} from '../lib/phrases'
import { formatReferenceLabel, type VerseData } from '../lib/reference'
import { qcfFontFamily } from './qcf'
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  renderImageToCanvas,
  TRANSLATION_FONTS,
  type ImageDesign,
  type VerticalPos,
} from './renderImage'

export type VideoTextMode = 'per_verse' | 'highlight' | 'phrases'
export type VideoQuality = '720p' | '1080p'

export type VideoCoverConfig = {
  enabled: boolean
  content: 'first' | 'all'
  verticalPos: VerticalPos
  fontScale: number // 60..140 %
  showLogo: boolean
  showSocial: boolean
  showCalligraphy: boolean
  showTranslation: boolean
  showReference: boolean
  durationSec: 0.6 | 1.5 | 3
}

export function defaultVideoCover(): VideoCoverConfig {
  return {
    enabled: false,
    content: 'first',
    verticalPos: 'center',
    fontScale: 100,
    showLogo: true,
    showSocial: true,
    showCalligraphy: true,
    showTranslation: true,
    showReference: true,
    durationSec: 1.5,
  }
}

export type VerseVideoTrack = {
  verse: VerseData
  durationMs: number
  phrases: PhraseSlice[]
  transSegments: PhraseSlice[]
  wordTimings: WordTiming[]
  phraseStartMs?: number[] // optional tap-sync overrides
}

export type VideoRenderState = {
  surah: number
  surahName: string
  surahArabic: string
  from: number
  to: number
  tracks: VerseVideoTrack[]
  loadedQcfPages: Set<number>
  sourceCredit: string
  siteTitle: string
  design: ImageDesign
  bgImage: HTMLImageElement | null
  bgVideo: HTMLVideoElement | null
  logoImage: HTMLImageElement | null
  textMode: VideoTextMode
  wordByWord: boolean
  wordGlow: boolean
  perPhraseTranslation: boolean
  movingBg: boolean
  cover: VideoCoverConfig
}

export function videoDimensions(ratio: ImageDesign['ratio'], quality: VideoQuality): { w: number; h: number } {
  const base = ASPECT_RATIOS[ratio]
  const scale = quality === '1080p' ? 1 : 720 / 1080
  // H.264 requires even width and height
  const w = Math.round((base.w * scale) / 2) * 2
  const h = Math.round((base.h * scale) / 2) * 2
  return { w, h }
}

export function totalVideoDurationMs(tracks: readonly VerseVideoTrack[], cover: VideoCoverConfig): number {
  const coverMs = cover.enabled ? Math.round(cover.durationSec * 1000) : 0
  const versesMs = tracks.reduce((sum, t) => sum + Math.max(500, t.durationMs), 0)
  return coverMs + Math.max(500, versesMs)
}

function drawBackgroundVideoCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  w: number,
  h: number,
): void {
  if (!video.videoWidth || !video.videoHeight) return
  const scale = Math.max(w / video.videoWidth, h / video.videoHeight)
  const dw = video.videoWidth * scale
  const dh = video.videoHeight * scale
  ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh)
}

/**
 * Renders one deterministic video frame at `timeMs` onto `canvas`.
 * Always renders at base design coordinates (e.g. 1080x1920) then scales cleanly if target canvas is 720p.
 */
export function renderVideoFrame(
  canvas: HTMLCanvasElement,
  state: VideoRenderState,
  timeMs: number,
  forceCover = false,
): void {
  const { design, tracks, cover, loadedQcfPages, bgImage, bgVideo, logoImage } = state
  if (tracks.length === 0) return

  const coverMs = cover.enabled ? Math.round(cover.durationSec * 1000) : 0
  const totalMs = totalVideoDurationMs(tracks, cover)
  const globalProgress = totalMs > 0 ? Math.min(1, Math.max(0, timeMs / totalMs)) : 0
  const frame = forceCover
    ? ({ phase: 'cover', coverProgress: 0 } as const)
    : resolvePlaybackFrame(timeMs, coverMs, tracks.map((t) => t.durationMs))

  // Animated design clone (Ken Burns zoom on photo when movingBg is on)
  const animatedDesign: ImageDesign = state.movingBg
    ? {
        ...design,
        photoZoom: Math.min(250, design.photoZoom + globalProgress * 12),
      }
    : design

  // 1. Cover phase
  if (frame.phase === 'cover') {
    const coverVerses = cover.content === 'first' ? [tracks[0].verse] : tracks.map((t) => t.verse)
    const coverDesign: ImageDesign = {
      ...animatedDesign,
      verticalPos: cover.verticalPos,
      arabicSize: Math.round(design.arabicSize * (cover.fontScale / 100)),
      translationSize: Math.round(design.translationSize * (cover.fontScale / 100)),
      showTranslation: cover.showTranslation,
      showReference: cover.showReference,
      showSurahCalligraphy: cover.showCalligraphy,
      logoMode: cover.showLogo ? design.logoMode : 'none',
      socialHandle: cover.showSocial ? design.socialHandle : '',
      socialIcons: cover.showSocial ? design.socialIcons : [],
    }
    renderImageToCanvas(canvas, {
      surah: state.surah,
      surahName: state.surahName,
      surahArabic: state.surahArabic,
      from: state.from,
      to: cover.content === 'first' ? state.from : state.to,
      verses: coverVerses,
      loadedQcfPages,
      sourceCredit: state.sourceCredit,
      siteTitle: state.siteTitle,
      design: coverDesign,
      bgImage,
      logoImage,
      arabicExcerpt: null,
      translationExcerpt: null,
    })
    if (bgVideo) overlayBgVideoBehind(canvas, bgVideo, state, frame.coverProgress)
    return
  }

  // 2. Active verse phase
  const track = tracks[frame.verseIndex] ?? tracks[0]

  // Mode A: Per verse — reuse full high-quality image renderer for active verse
  if (state.textMode === 'per_verse' || (state.textMode === 'highlight' && tracks.length === 1)) {
    renderImageToCanvas(canvas, {
      surah: state.surah,
      surahName: state.surahName,
      surahArabic: state.surahArabic,
      from: track.verse.a,
      to: track.verse.a,
      verses: [track.verse],
      loadedQcfPages,
      sourceCredit: state.sourceCredit,
      siteTitle: state.siteTitle,
      design: animatedDesign,
      bgImage,
      logoImage,
      arabicExcerpt: null,
      translationExcerpt: null,
    })
    applyMovingShimmerAndBgVideo(canvas, state, globalProgress)
    return
  }

  // Mode B: Highlight active verse among all selected verses
  if (state.textMode === 'highlight') {
    renderHighlightFrame(canvas, state, animatedDesign, frame.verseIndex)
    applyMovingShimmerAndBgVideo(canvas, state, globalProgress)
    return
  }

  // Mode C: Phrases follow recitation (Reel style + optional word-by-word reveal & golden glow)
  const phrases = track.phrases.length > 0 ? track.phrases : [{ startWord: 0, endWord: Math.max(0, track.verse.w.length - 1) }]
  const timings = track.wordTimings

  // Determine active word index & active phrase index
  let activeWordIdx = 0
  for (let i = 0; i < timings.length; i++) {
    if (frame.localMs >= timings[i].startMs) activeWordIdx = i
  }

  let activePhraseIdx = 0
  if (track.phraseStartMs && track.phraseStartMs.length === phrases.length) {
    for (let i = 0; i < track.phraseStartMs.length; i++) {
      if (frame.localMs >= track.phraseStartMs[i]) activePhraseIdx = i
    }
  } else {
    for (let i = 0; i < phrases.length; i++) {
      if (activeWordIdx >= phrases[i].startWord && activeWordIdx <= phrases[i].endWord) {
        activePhraseIdx = i
        break
      }
    }
  }

  const phrase = phrases[activePhraseIdx] ?? phrases[0]
  const transSeg = state.perPhraseTranslation
    ? (track.transSegments[activePhraseIdx] ?? null)
    : null

  // If wordByWord is on, reveal words progressively up to activeWordIdx inside the phrase
  const visibleEnd = state.wordByWord
    ? Math.max(phrase.startWord, Math.min(phrase.endWord, activeWordIdx))
    : phrase.endWord

  renderImageToCanvas(canvas, {
    surah: state.surah,
    surahName: state.surahName,
    surahArabic: state.surahArabic,
    from: track.verse.a,
    to: track.verse.a,
    verses: [track.verse],
    loadedQcfPages,
    sourceCredit: state.sourceCredit,
    siteTitle: state.siteTitle,
    design: animatedDesign,
    bgImage,
    logoImage,
    arabicExcerpt: { start: phrase.startWord, end: visibleEnd },
    translationExcerpt: transSeg ? { start: transSeg.startWord, end: transSeg.endWord } : null,
  })

  // Optional golden glow overlay on the active word when wordGlow is enabled
  if (state.wordGlow && activeWordIdx >= phrase.startWord && activeWordIdx <= visibleEnd) {
    const ctx = canvas.getContext('2d')
    const wObj = track.verse.w[activeWordIdx]
    if (ctx && wObj) {
      const hasQcf = loadedQcfPages.has(wObj[1])
      ctx.save()
      ctx.fillStyle = '#f7d154'
      ctx.shadowColor = 'rgba(247, 209, 84, 0.75)'
      ctx.shadowBlur = 18
      ctx.font = `600 24px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.globalAlpha = 0.85
      // Subtle golden progress bar at the bottom of the verse block
      const barW = Math.round(canvas.width * 0.28)
      const barX = (canvas.width - barW) / 2
      const barY = canvas.height - 102
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      ctx.beginPath()
      ctx.roundRect(barX, barY, barW, 5, 3)
      ctx.fill()
      ctx.fillStyle = '#f7d154'
      ctx.beginPath()
      ctx.roundRect(barX, barY, Math.max(8, barW * frame.verseProgress), 5, 3)
      ctx.fill()
      if (!hasQcf) ctx.restore()
      else ctx.restore()
    }
  }

  applyMovingShimmerAndBgVideo(canvas, state, globalProgress)
}

function applyMovingShimmerAndBgVideo(
  canvas: HTMLCanvasElement,
  state: VideoRenderState,
  progress: number,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (state.bgVideo) {
    overlayBgVideoBehind(canvas, state.bgVideo, state, progress)
    return
  }
  if (!state.movingBg || state.bgImage) return
  // Gentle drifting ambient light on gradient presets
  const w = canvas.width
  const h = canvas.height
  const cx = w * (0.25 + 0.5 * Math.sin(progress * Math.PI * 2))
  const cy = h * (0.3 + 0.15 * Math.cos(progress * Math.PI * 2))
  const preset = BACKGROUND_PRESETS.find((p) => p.key === state.design.bgPreset)
  if (!preset) return
  ctx.save()
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.45)
  g.addColorStop(0, 'rgba(255, 255, 255, 0.055)')
  g.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}

function overlayBgVideoBehind(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  state: VideoRenderState,
  _progress: number,
): void {
  // Composite video frame behind the already-drawn canvas content when a custom video is active
  if (!video.videoWidth || !video.videoHeight) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  drawBackgroundVideoCover(ctx, video, canvas.width, canvas.height)
  ctx.restore()
  void state
}

type HighlightToken = { text: string; fontFamily: string }

function toArabicDigits(n: number): string {
  const digits = '٠١٢٣٤٥٦٧٨٩'
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d)
}

function tokensForVerse(v: VerseData, loadedQcfPages: Set<number>): HighlightToken[] {
  const canQcf = v.w.length > 0 && v.w.every((w) => loadedQcfPages.has(w[1]))
  if (canQcf) return v.w.map((w) => ({ text: w[0], fontFamily: qcfFontFamily(w[1]) }))
  const out = v.u
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ text: word, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif' }))
  out.push({ text: `﴿${toArabicDigits(v.a)}﴾`, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif' })
  return out
}

function wrapArabicTokens(
  ctx: CanvasRenderingContext2D,
  tokens: HighlightToken[],
  fontSize: number,
  maxWidth: number,
): Array<{ tokens: HighlightToken[]; widths: number[]; totalW: number; spaceW: number }> {
  const spaceW = fontSize * 0.2
  const lines: Array<{ tokens: HighlightToken[]; widths: number[]; totalW: number; spaceW: number }> = []
  let curT: HighlightToken[] = []
  let curW: number[] = []
  let sum = 0
  for (const tok of tokens) {
    ctx.font = `${fontSize}px "${tok.fontFamily}", serif`
    const w = ctx.measureText(tok.text).width
    const gap = curT.length > 0 ? spaceW : 0
    if (curT.length > 0 && sum + gap + w > maxWidth) {
      lines.push({ tokens: curT, widths: curW, totalW: sum, spaceW })
      curT = [tok]
      curW = [w]
      sum = w
    } else {
      curT.push(tok)
      curW.push(w)
      sum += gap + w
    }
  }
  if (curT.length > 0) lines.push({ tokens: curT, widths: curW, totalW: sum, spaceW })
  return lines
}

function wrapLatin(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (cur && ctx.measureText(next).width > maxWidth) {
      lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/**
 * Renders ALL selected verses stacked on screen:
 * - Active verse (activeIndex): 100% opacity + subtle golden highlight card & glow.
 * - Inactive verses: dimmed to 34% opacity for calm visual context.
 */
function renderHighlightFrame(
  canvas: HTMLCanvasElement,
  state: VideoRenderState,
  design: ImageDesign,
  activeIndex: number,
): void {
  // Reuse renderImageToCanvas for background, photo/overlay, logo, social & footer by passing empty verses first
  renderImageToCanvas(canvas, {
    surah: state.surah,
    surahName: state.surahName,
    surahArabic: state.surahArabic,
    from: state.from,
    to: state.to,
    verses: [],
    loadedQcfPages: state.loadedQcfPages,
    sourceCredit: state.sourceCredit,
    siteTitle: state.siteTitle,
    design: { ...design, showReference: false, showSurahCalligraphy: false },
    bgImage: state.bgImage,
    logoImage: state.logoImage,
    arabicExcerpt: null,
    translationExcerpt: null,
  })

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const preset = BACKGROUND_PRESETS.find((p) => p.key === design.bgPreset)
  const transFontCss = TRANSLATION_FONTS[design.translationFont].css

  const safeTop = Math.round(h * (design.logoMode !== 'none' ? 0.14 : 0.08))
  const safeBottom = Math.round(h * (design.socialHandle.trim() || design.socialIcons.length ? 0.16 : 0.11))
  const availableH = h - safeTop - safeBottom
  const padX = Math.max(56, design.arabicMargin)
  const cardPadX = 28
  const cardPadY = 20
  const maxTextW = Math.max(240, w - padX * 2 - cardPadX * 2)

  // Auto-shrink across all verses so the full stack fits cleanly
  let scale = 1
  let arabicSize = design.arabicSize
  let transSize = design.translationSize
  let blockGap = 24
  let measured: Array<{
    arabicLines: ReturnType<typeof wrapArabicTokens>
    transLines: string[]
    blockH: number
  }> = []
  let totalH = 0
  let refSize = 26

  for (let attempt = 0; attempt < 14; attempt++) {
    arabicSize = Math.max(24, Math.round(design.arabicSize * scale))
    transSize = Math.max(17, Math.round(design.translationSize * scale))
    refSize = Math.max(18, Math.round(transSize * 0.78))
    blockGap = Math.max(12, Math.round(24 * scale))
    const aLineH = arabicSize * 1.65
    const tLineH = transSize * 1.48

    measured = state.tracks.map((tr) => {
      const tokens = tokensForVerse(tr.verse, state.loadedQcfPages)
      const arabicLines = wrapArabicTokens(ctx, tokens, arabicSize, maxTextW)
      let transLines: string[] = []
      if (design.showTranslation && tr.verse.t) {
        ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
        const prefix = state.tracks.length > 1 ? `(${tr.verse.a}) ` : ''
        transLines = wrapLatin(ctx, `${prefix}${tr.verse.t}`, maxTextW)
      }
      const aH = arabicLines.length * aLineH
      const tGap = transLines.length > 0 ? Math.round(arabicSize * 0.35) : 0
      const tH = transLines.length * tLineH
      return { arabicLines, transLines, blockH: cardPadY * 2 + aH + tGap + tH }
    })

    const stackH = measured.reduce((sum, m) => sum + m.blockH, 0) + Math.max(0, measured.length - 1) * blockGap
    const refH = design.showReference ? refSize * 1.6 + 18 : 0
    totalH = stackH + refH
    if (totalH <= availableH || scale <= 0.36) break
    scale *= 0.88
  }

  let y = safeTop
  if (design.verticalPos === 'center') y = safeTop + Math.max(0, (availableH - totalH) / 2)
  else if (design.verticalPos === 'bottom') y = safeTop + Math.max(0, availableH - totalH)
  y += (design.verticalNudge / 100) * h
  y = Math.max(safeTop * 0.6, Math.min(h - safeBottom - totalH * 0.5, y))

  const aLineH = arabicSize * 1.65
  const tLineH = transSize * 1.48
  const isLightBg = preset ? preset.key === 'mist' || preset.key === 'cream' : false

  for (let idx = 0; idx < state.tracks.length; idx++) {
    const m = measured[idx]
    const isActive = idx === activeIndex

    ctx.save()
    // Highlight pill behind the currently recited verse
    if (isActive) {
      ctx.fillStyle = isLightBg ? 'rgba(180, 130, 30, 0.12)' : 'rgba(247, 209, 84, 0.14)'
      ctx.strokeStyle = isLightBg ? 'rgba(160, 110, 20, 0.45)' : 'rgba(247, 209, 84, 0.52)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.roundRect(padX, y, w - padX * 2, m.blockH, 20)
      ctx.fill()
      ctx.stroke()
    }

    ctx.globalAlpha = isActive ? 1 : 0.34

    // Arabic lines (RTL)
    ctx.fillStyle = design.arabicColor
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    if (isActive) {
      ctx.shadowColor = isLightBg ? 'rgba(0,0,0,0.12)' : 'rgba(247, 209, 84, 0.38)'
      ctx.shadowBlur = 18
    }
    let lineY = y + cardPadY + aLineH / 2
    for (const line of m.arabicLines) {
      let cursorX = w - padX - cardPadX
      if (design.arabicAlign === 'center') cursorX = w / 2 + line.totalW / 2
      else if (design.arabicAlign === 'left') cursorX = padX + cardPadX + line.totalW
      for (let j = 0; j < line.tokens.length; j++) {
        ctx.font = `${arabicSize}px "${line.tokens[j].fontFamily}", serif`
        ctx.fillText(line.tokens[j].text, cursorX, lineY)
        cursorX -= line.widths[j] + line.spaceW
      }
      lineY += aLineH
    }
    ctx.shadowBlur = 0

    // Translation lines
    if (m.transLines.length > 0) {
      lineY += Math.round(arabicSize * 0.2)
      ctx.fillStyle = design.translationColor
      ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
      const align = design.translationAlign === 'justify' ? 'left' : design.translationAlign
      ctx.textAlign = align
      const tx = align === 'center' ? w / 2 : align === 'right' ? w - padX - cardPadX : padX + cardPadX
      for (const tLine of m.transLines) {
        ctx.fillText(tLine, tx, lineY)
        lineY += tLineH
      }
    }
    ctx.restore()

    y += m.blockH + blockGap
  }

  // Reference label
  if (design.showReference) {
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.translationColor
    ctx.globalAlpha = 0.9
    ctx.font = `600 ${refSize}px ${transFontCss}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(formatReferenceLabel(state.surahName, state.surah, state.from, state.to), w / 2, y + refSize * 0.6)
    ctx.restore()
  }
}
