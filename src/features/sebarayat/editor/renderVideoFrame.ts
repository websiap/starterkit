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
  // Without a cover, the first frame is the picture apps show for the video: the text is there from the start.
  const opening = frame.verseIndex === 0 && !cover.enabled

function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function verseFadeOpacity(localMs: number, durationMs: number, fadesIn: boolean, hasNext: boolean): number {
  const fadeInMs = Math.min(380, durationMs * 0.25)
  const fadeOutMs = Math.min(320, durationMs * 0.22)
  if (fadesIn && fadeInMs > 0 && localMs < fadeInMs) {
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
        ? verseFadeOpacity(frame.localMs, track.durationMs, !opening, frame.verseIndex < tracks.length - 1)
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

  // Mode C: Phrases follow recitation (locked layout, smooth word fade-in + golden glow, smooth phrase transitions)
  renderPhraseFrame(canvas, state, animatedDesign, track, frame.verseIndex, frame.localMs, opening)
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

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 255,
      parseInt(clean[1] + clean[1], 16) || 255,
      parseInt(clean[2] + clean[2], 16) || 255,
    ]
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 255,
      parseInt(clean.slice(2, 4), 16) || 255,
      parseInt(clean.slice(4, 6), 16) || 255,
    ]
  }
  return [255, 255, 255]
}

function lerpColor(baseHex: string, targetRgb: [number, number, number], t: number): string {
  const c = Math.max(0, Math.min(1, t))
  const [r0, g0, b0] = parseHexColor(baseHex)
  const r = Math.round(r0 + (targetRgb[0] - r0) * c)
  const g = Math.round(g0 + (targetRgb[1] - g0) * c)
  const b = Math.round(b0 + (targetRgb[2] - b0) * c)
  return `rgb(${r}, ${g}, ${b})`
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

/**
 * Renders Reel-style "Phrases follow recitation" with:
 * - Locked layout for the entire phrase (zero horizontal jump as words appear)
 * - Per-word smooth fade-in (180ms) at its exact timing
 * - Per-word golden glow & smooth color blend while recited
 * - Smooth phrase-level fade-in/fade-out between phrases and verses
 * - `opening`: the first phrase of a video without a cover is complete from its first frame (only the glow follows)
 */
function renderPhraseFrame(
  canvas: HTMLCanvasElement,
  state: VideoRenderState,
  design: ImageDesign,
  track: VerseVideoTrack,
  verseIndex: number,
  localMs: number,
  opening: boolean,
): void {
  // Steady background, photo/overlay, logo, social block, and required source footer
  renderImageToCanvas(canvas, {
    surah: state.surah,
    surahName: state.surahName,
    surahArabic: state.surahArabic,
    from: track.verse.a,
    to: track.verse.a,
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

  const v = track.verse
  const phrases = track.phrases.length > 0 ? track.phrases : [{ startWord: 0, endWord: Math.max(0, v.w.length - 1) }]
  const timings = track.wordTimings

  // Compute start/end window for each phrase
  const phraseStarts = phrases.map((p, idx) => {
    if (track.phraseStartMs && track.phraseStartMs.length === phrases.length) return track.phraseStartMs[idx]
    return timings[p.startWord]?.startMs ?? 0
  })
  const phraseEnds = phrases.map((_, idx) =>
    idx < phrases.length - 1 ? phraseStarts[idx + 1] : track.durationMs,
  )

  let activePhraseIdx = 0
  for (let i = 0; i < phrases.length; i++) {
    if (localMs >= phraseStarts[i]) activePhraseIdx = i
  }

  const phrase = phrases[activePhraseIdx] ?? phrases[0]
  const pStart = phraseStarts[activePhraseIdx] ?? 0
  const pEnd = phraseEnds[activePhraseIdx] ?? track.durationMs
  const pDur = Math.max(300, pEnd - pStart)
  const hasNext = activePhraseIdx < phrases.length - 1 || verseIndex < state.tracks.length - 1

  // Smooth phrase-level fade-in / fade-out (never swallow a short final word in the phrase!)
  const lastSpokenIdx =
    phrase.endWord > phrase.startWord && v.w[phrase.endWord]?.[3] === 1
      ? phrase.endWord - 1
      : phrase.endWord
  const lastWordStart = timings[lastSpokenIdx]?.startMs ?? pStart
  const fadeInMs = Math.min(200, pDur * 0.25)
  const maxSafeFadeOut = Math.max(0, pEnd - lastWordStart - 60)
  const fadeOutMs = Math.min(180, pDur * 0.2, maxSafeFadeOut)
  const openingPhrase = opening && activePhraseIdx === 0
  let phraseAlpha = 1
  if (!openingPhrase && fadeInMs > 0 && localMs - pStart < fadeInMs) {
    phraseAlpha = smoothstep((localMs - pStart) / fadeInMs)
  } else if (hasNext && fadeOutMs > 0 && pEnd - localMs < fadeOutMs) {
    phraseAlpha = smoothstep((pEnd - localMs) / fadeOutMs)
  }

  const w = canvas.width
  const h = canvas.height
  const preset = BACKGROUND_PRESETS.find((p) => p.key === design.bgPreset)
  const transFontCss = TRANSLATION_FONTS[design.translationFont].css
  const safeTop = Math.round(h * (design.logoMode !== 'none' ? 0.14 : 0.09))
  const safeBottom = Math.round(h * (design.socialHandle.trim() || design.socialIcons.length ? 0.15 : 0.11))
  const availableH = h - safeTop - safeBottom
  const arabicMaxW = Math.max(240, w - design.arabicMargin * 2)
  const transMaxW = Math.max(240, w - design.translationMargin * 2)

  // Build ALL tokens of the active phrase upfront so layout is 100% locked
  const canQcf = v.w.length > 0 && v.w.every((word) => state.loadedQcfPages.has(word[1]))
  const allTokens: Array<{ text: string; fontFamily: string; wordIndex: number }> = []
  if (canQcf) {
    for (let wi = phrase.startWord; wi <= phrase.endWord && wi < v.w.length; wi++) {
      allTokens.push({ text: v.w[wi][0], fontFamily: qcfFontFamily(v.w[wi][1]), wordIndex: wi })
    }
  } else {
    const rawWords = v.u.split(/\s+/).filter(Boolean)
    rawWords.push(`﴿${toArabicDigits(v.a)}﴾`)
    for (let wi = phrase.startWord; wi <= phrase.endWord && wi < rawWords.length; wi++) {
      allTokens.push({
        text: rawWords[wi],
        fontFamily: '"Amiri", "Traditional Arabic", "Geeza Pro", serif',
        wordIndex: wi,
      })
    }
  }

  // Translation segment for active phrase
  const allTransWords = v.t.trim().split(/\s+/).filter(Boolean)
  const transSeg = state.perPhraseTranslation ? track.transSegments[activePhraseIdx] : null
  const transText = design.showTranslation
    ? (transSeg ? allTransWords.slice(transSeg.startWord, transSeg.endWord + 1).join(' ') : v.t.trim())
    : ''

  // Auto-shrink once for the FULL phrase
  let scale = 1
  let arabicSize = design.arabicSize
  let transSize = design.translationSize
  let refSize = Math.round(Math.max(24, transSize * 0.72))
  let arabicLineH = arabicSize * 1.72
  let transLineH = transSize * 1.55
  let arabicLines: Array<{ tokens: typeof allTokens; widths: number[]; totalW: number; spaceW: number }> = []
  let transLines: string[] = []
  let totalH = 0

  for (let attempt = 0; attempt < 12; attempt++) {
    arabicSize = Math.max(28, Math.round(design.arabicSize * scale))
    transSize = Math.max(20, Math.round(design.translationSize * scale))
    refSize = Math.max(20, Math.round(transSize * 0.74))
    arabicLineH = arabicSize * 1.72
    transLineH = transSize * 1.55

    // Wrap locked phrase tokens
    const spaceW = arabicSize * 0.2
    arabicLines = []
    let curT: typeof allTokens = []
    let curW: number[] = []
    let sum = 0
    for (const tok of allTokens) {
      ctx.font = `${arabicSize}px "${tok.fontFamily}", serif`
      const tw = ctx.measureText(tok.text).width
      const gap = curT.length > 0 ? spaceW : 0
      if (curT.length > 0 && sum + gap + tw > arabicMaxW) {
        arabicLines.push({ tokens: curT, widths: curW, totalW: sum, spaceW })
        curT = [tok]
        curW = [tw]
        sum = tw
      } else {
        curT.push(tok)
        curW.push(tw)
        sum += gap + tw
      }
    }
    if (curT.length > 0) arabicLines.push({ tokens: curT, widths: curW, totalW: sum, spaceW })

    if (transText) {
      ctx.font = `${design.translationWeight} ${transSize}px ${transFontCss}`
      const words = transText.split(/\s+/).filter(Boolean)
      transLines = []
      let cur = ''
      for (const word of words) {
        const next = cur ? `${cur} ${word}` : word
        if (cur && ctx.measureText(next).width > transMaxW) {
          transLines.push(cur)
          cur = word
        } else {
          cur = next
        }
      }
      if (cur) transLines.push(cur)
    } else {
      transLines = []
    }

    const arabicH = arabicLines.length * arabicLineH
    const transGap = transLines.length > 0 ? Math.round(arabicSize * 0.55) : 0
    const transH = transLines.length * transLineH
    const refGap = design.showReference ? Math.round(transSize * 0.85) : 0
    const refH = design.showReference ? refSize * 1.4 : 0
    totalH = arabicH + transGap + transH + refGap + refH
    if (totalH <= availableH || scale <= 0.45) break
    scale *= 0.9
  }

  let y = safeTop
  if (design.verticalPos === 'center') y = safeTop + Math.max(0, (availableH - totalH) / 2)
  else if (design.verticalPos === 'bottom') y = safeTop + Math.max(0, availableH - totalH)
  y += (design.verticalNudge / 100) * h
  y = Math.max(safeTop * 0.55, Math.min(h - safeBottom - totalH * 0.5, y))

  // Draw Arabic phrase tokens in their LOCKED positions with per-word fade-in & golden glow
  const GOLD_RGB: [number, number, number] = [245, 207, 110]
  ctx.save()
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
      const timing = timings[tok.wordIndex]
      const wStart = timing?.startMs ?? pStart
      const wEnd = timing?.endMs ?? pEnd

      // Per-word reveal opacity (locked position; short words like "مِّن" fade in fast so they are always legible)
      const wordDur = Math.max(60, wEnd - wStart)
      const wordFadeMs = Math.min(160, Math.max(40, wordDur * 0.45))
      let wordAlpha = 1
      if (state.wordByWord && !openingPhrase) {
        if (localMs < wStart) {
          wordAlpha = 0
        } else {
          wordAlpha = smoothstep((localMs - wStart) / wordFadeMs)
        }
      }

      const finalAlpha = wordAlpha * phraseAlpha
      if (finalAlpha > 0.005) {
        // Smooth golden glow while the word is actively recited, then gentle decay back to base color
        let glow = 0
        if (state.wordGlow && localMs >= wStart) {
          if (localMs <= wEnd) {
            glow = smoothstep((localMs - wStart) / 110)
          } else if (localMs < wEnd + 240) {
            glow = 1 - smoothstep((localMs - wEnd) / 240)
          }
        }

        ctx.globalAlpha = finalAlpha
        ctx.fillStyle = glow > 0.01 ? lerpColor(design.arabicColor, GOLD_RGB, glow) : design.arabicColor

        if (glow > 0.01) {
          ctx.shadowColor = `rgba(245, 207, 110, ${(0.72 * glow).toFixed(2)})`
          ctx.shadowBlur = Math.round(22 * glow)
          ctx.shadowOffsetY = 0
        } else if (design.arabicShadow > 0) {
          ctx.shadowColor = `rgba(0, 0, 0, ${(design.arabicShadow / 100) * 0.78})`
          ctx.shadowBlur = Math.round((design.arabicShadow / 100) * 26)
          ctx.shadowOffsetY = Math.round((design.arabicShadow / 100) * 6)
        } else {
          ctx.shadowBlur = 0
          ctx.shadowOffsetY = 0
        }

        ctx.font = `${arabicSize}px "${tok.fontFamily}", serif`
        ctx.fillText(tok.text, cursorX, y)
      }

      cursorX -= line.widths[j] + gap
    }
    y += arabicLineH
  }
  ctx.restore()

  // Translation segment (fades smoothly with phrase)
  if (transLines.length > 0 && phraseAlpha > 0.005) {
    y += Math.round(arabicSize * 0.3)
    ctx.save()
    ctx.fillStyle = design.translationColor
    ctx.globalAlpha = phraseAlpha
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

  // Reference label
  if (design.showReference && phraseAlpha > 0.005) {
    y += Math.round(transSize * 0.5)
    ctx.save()
    ctx.fillStyle = preset ? preset.defaultAccent : design.translationColor
    ctx.globalAlpha = (preset ? 0.95 : 0.8) * phraseAlpha
    ctx.font = `600 ${refSize}px ${transFontCss}`
    ctx.textBaseline = 'middle'
    const align = design.translationAlign === 'justify' ? 'center' : design.translationAlign
    ctx.textAlign = align
    const refX =
      align === 'center' ? w / 2 : align === 'right' ? w - design.translationMargin : design.translationMargin
    ctx.fillText(formatReferenceLabel(state.surahName, state.surah, track.verse.a, track.verse.a), refX, y)
    ctx.restore()
  }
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
