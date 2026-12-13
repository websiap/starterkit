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

function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function verseFadeOpacity(localMs: number, durationMs: number, hasNext: boolean): number {
  const fadeInMs = Math.min(380, durationMs * 0.25)
  const fadeOutMs = Math.min(320, durationMs * 0.22)
  if (fadeInMs > 0 && localMs < fadeInMs) {
    return easeInOut(localMs / fadeInMs)
  }
  if (hasNext && fadeOutMs > 0 && localMs > durationMs - fadeOutMs) {
    return easeInOut((durationMs - localMs) / fadeOutMs)
  }
  return 1
}

  // Mode A: Per verse — smooth fade-in / fade-out on text while keeping background/logo/social steady
  if (state.textMode === 'per_verse' || (state.textMode === 'highlight' && tracks.length === 1)) {
    const fadeAlpha =
      tracks.length > 1 || cover.enabled
        ? verseFadeOpacity(frame.localMs, track.durationMs, frame.verseIndex < tracks.length - 1)
        : 1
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
      textOpacity: fadeAlpha,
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

type HighlightToken = { text: string; fontFamily: string; verseIndex: number }
type TransWord = { text: string; verseIndex: number }

function toArabicDigits(n: number): string {
  const digits = '٠١٢٣٤٥٦٧٨٩'
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? d)
}

function tokensForAllVerses(tracks: readonly VerseVideoTrack[], loadedQcfPages: Set<number>): HighlightToken[] {
  const out: HighlightToken[] = []
  for (let vi = 0; vi < tracks.length; vi++) {
    const v = tracks[vi].verse
    const canQcf = v.w.length > 0 && v.w.every((w) => loadedQcfPages.has(w[1]))
    if (canQcf) {
      for (const w of v.w) out.push({ text: w[0], fontFamily: qcfFontFamily(w[1]), verseIndex: vi })
    } else {
      for (const word of v.u.split(/\s+/).filter(Boolean)) {
        out.push({ text: word, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif', verseIndex: vi })
      }
      out.push({ text: `﴿${toArabicDigits(v.a)}﴾`, fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif', verseIndex: vi })
    }
  }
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

function transWordsForAllVerses(tracks: readonly VerseVideoTrack[]): TransWord[] {
  const out: TransWord[] = []
  for (let vi = 0; vi < tracks.length; vi++) {
    const v = tracks[vi].verse
    const text = tracks.length > 1 ? `(${v.a}) ${v.t}` : v.t
    for (const word of text.trim().split(/\s+/).filter(Boolean)) {
      out.push({ text: word, verseIndex: vi })
    }
  }
  return out
}

function wrapLatinWords(
  ctx: CanvasRenderingContext2D,
  words: TransWord[],
  maxWidth: number,
): Array<{ words: TransWord[]; widths: number[]; totalW: number; spaceW: number }> {
  const spaceW = ctx.measureText(' ').width
  const lines: Array<{ words: TransWord[]; widths: number[]; totalW: number; spaceW: number }> = []
  let curW: TransWord[] = []
  let curWidths: number[] = []
  let sum = 0
  for (const w of words) {
    const width = ctx.measureText(w.text).width
    const gap = curW.length > 0 ? spaceW : 0
    if (curW.length > 0 && sum + gap + width > maxWidth) {
      lines.push({ words: curW, widths: curWidths, totalW: sum, spaceW })
      curW = [w]
      curWidths = [width]
      sum = width
    } else {
      curW.push(w)
      curWidths.push(width)
      sum += gap + width
    }
  }
  if (curW.length > 0) lines.push({ words: curW, widths: curWidths, totalW: sum, spaceW })
  return lines
}

/**
 * Renders ALL selected verses as ONE continuous Mushaf paragraph + ONE continuous translation paragraph:
 * - Active verse tokens/words: 100% opacity (bright).
 * - Other verses' tokens/words: dimmed to 34% opacity (no boxes or cards).
 */
function renderHighlightFrame(
  canvas: HTMLCanvasElement,
  state: VideoRenderState,
  design: ImageDesign,
  activeIndex: number,
): void {
  // Draw background, photo/overlay, logo, social block, and required source credit footer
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

  const safeTop = Math.round(h * (design.logoMode !== 'none' ? 0.14 : 0.09))
  const safeBottom = Math.round(h * (design.socialHandle.trim() || design.socialIcons.length ? 0.15 : 0.11))
  const availableH = h - safeTop - safeBottom
  const arabicMaxW = Math.max(240, w - design.arabicMargin * 2)
  const transMaxW = Math.max(240, w - design.translationMargin * 2)

  const arabicTokens = tokensForAllVerses(state.tracks, state.loadedQcfPages)
  const transWords = design.showTranslation ? transWordsForAllVerses(state.tracks) : []

  // Auto-shrink so the continuous Arabic + translation paragraphs fit inside availableH
  let scale = 1
  let arabicSize = design.arabicSize
  let transSize = design.translationSize
  let refSize = Math.round(Math.max(24, transSize * 0.72))
  let calSize = Math.round(Math.max(40, arabicSize * 0.76))
  let arabicLineH = arabicSize * 1.72
  let transLineH = transSize * 1.55
  let arabicLines = wrapArabicTokens(ctx, arabicTokens, arabicSize, arabicMaxW)
  let transLines: ReturnType<typeof wrapLatinWords> = []
  let totalH = 0

  for (let attempt = 0; attempt < 12; attempt++) {
    arabicSize = Math.max(28, Math.round(design.arabicSize * scale))
    transSize = Math.max(20, Math.round(design.translationSize * scale))
    refSize = Math.max(20, Math.round(transSize * 0.74))
    calSize = Math.max(32, Math.round(arabicSize * 0.76))
    arabicLineH = arabicSize * 1.72
    transLineH = transSize * 1.55

    arabicLines = wrapArabicTokens(ctx, arabicTokens, arabicSize, arabicMaxW)
    if (transWords.length > 0) {
      ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
      transLines = wrapLatinWords(ctx, transWords, transMaxW)
    } else {
      transLines = []
    }

    const calH = design.showSurahCalligraphy && state.surahArabic ? calSize * 1.5 : 0
    const arabicH = arabicLines.length * arabicLineH
    const transGap = transLines.length > 0 ? Math.round(arabicSize * 0.55) : 0
    const transH = transLines.length * transLineH
    const refGap = design.showReference ? Math.round(transSize * 0.85) : 0
    const refH = design.showReference ? refSize * 1.4 : 0
    totalH = calH + arabicH + transGap + transH + refGap + refH
    if (totalH <= availableH || scale <= 0.45) break
    scale *= 0.9
  }

  let y = safeTop
  if (design.verticalPos === 'center') y = safeTop + Math.max(0, (availableH - totalH) / 2)
  else if (design.verticalPos === 'bottom') y = safeTop + Math.max(0, availableH - totalH)
  y += (design.verticalNudge / 100) * h
  y = Math.max(safeTop * 0.55, Math.min(h - safeBottom - totalH * 0.5, y))

  // Optional surah calligraphy
  if (design.showSurahCalligraphy && state.surahArabic) {
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.arabicColor
    ctx.globalAlpha = 0.92
    ctx.font = `${calSize}px "Amiri", "Traditional Arabic", "Geeza Pro", serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(`سُورَةُ ${state.surahArabic}`, w / 2, y + calSize * 0.55)
    ctx.restore()
    y += calSize * 1.45
  }

  // Continuous RTL Arabic paragraph — highlight only active verse's tokens
  ctx.save()
  ctx.fillStyle = design.arabicColor
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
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
      const isActive = tok.verseIndex === activeIndex
      ctx.globalAlpha = isActive ? 1 : 0.34
      if (isActive && design.arabicShadow > 0) {
        ctx.shadowColor = `rgba(0, 0, 0, ${(design.arabicShadow / 100) * 0.78})`
        ctx.shadowBlur = Math.round((design.arabicShadow / 100) * 26)
        ctx.shadowOffsetY = Math.round((design.arabicShadow / 100) * 6)
      } else {
        ctx.shadowBlur = 0
        ctx.shadowOffsetY = 0
      }
      ctx.font = `${arabicSize}px "${tok.fontFamily}", serif`
      ctx.fillText(tok.text, cursorX, y)
      cursorX -= line.widths[j] + gap
    }
    y += arabicLineH
  }
  ctx.restore()

  // Continuous Latin translation paragraph — highlight only active verse's words
  if (transLines.length > 0) {
    y += Math.round(arabicSize * 0.3)
    ctx.save()
    ctx.fillStyle = design.translationColor
    ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'

    for (let i = 0; i < transLines.length; i++) {
      const line = transLines[i]
      const isLast = i === transLines.length - 1
      let gap = line.spaceW
      if (design.translationAlign === 'justify' && !isLast && line.words.length > 1) {
        gap = line.spaceW + (transMaxW - line.totalW) / (line.words.length - 1)
      }
      const lineW =
        design.translationAlign === 'justify' && !isLast && line.words.length > 1 ? transMaxW : line.totalW

      let cursorX = design.translationMargin
      if (design.translationAlign === 'center') cursorX = (w - lineW) / 2
      else if (design.translationAlign === 'right') cursorX = w - design.translationMargin - lineW

      for (let j = 0; j < line.words.length; j++) {
        const word = line.words[j]
        ctx.globalAlpha = word.verseIndex === activeIndex ? 1 : 0.34
        ctx.fillText(word.text, cursorX, y)
        cursorX += line.widths[j] + gap
      }
      y += transLineH
    }
    ctx.restore()
  }

  // Reference label
  if (design.showReference) {
    y += Math.round(transSize * 0.5)
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.translationColor
    ctx.globalAlpha = preset ? 0.95 : 0.8
    ctx.font = `600 ${refSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    const align = design.translationAlign === 'justify' ? 'center' : design.translationAlign
    ctx.textAlign = align
    const refX =
      align === 'center' ? w / 2 : align === 'right' ? w - design.translationMargin : design.translationMargin
    ctx.fillText(formatReferenceLabel(state.surahName, state.surah, state.from, state.to), refX, y)
    ctx.restore()
  }
}
