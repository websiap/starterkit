import {
  resolvePlaybackFrame,
  type PhraseSlice,
  type WordTiming,
} from '../lib/phrases'
import type { VerseData } from '../lib/reference'
import { qcfFontFamily } from './qcf'
import {
  ASPECT_RATIOS,
  BACKGROUND_PRESETS,
  renderImageToCanvas,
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

  // Mode B: Highlight active verse among multiple verses
  if (state.textMode === 'highlight') {
    // Render active verse prominently with subtle context indicator
    renderImageToCanvas(canvas, {
      surah: state.surah,
      surahName: state.surahName,
      surahArabic: state.surahArabic,
      from: state.from,
      to: state.to,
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
    // Progress pills at top showing which verse is currently recited
    const ctx = canvas.getContext('2d')
    if (ctx && tracks.length > 1) {
      const w = canvas.width
      const pillGap = 10
      const pillW = Math.min(72, (w - 180 - pillGap * (tracks.length - 1)) / tracks.length)
      const totalW = tracks.length * pillW + (tracks.length - 1) * pillGap
      let x = (w - totalW) / 2
      const y = 32
      ctx.save()
      for (let i = 0; i < tracks.length; i++) {
        ctx.fillStyle = i === frame.verseIndex ? '#f5cf6e' : 'rgba(255,255,255,0.28)'
        ctx.beginPath()
        ctx.roundRect(x, y, pillW, 6, 3)
        ctx.fill()
        x += pillW + pillGap
      }
      ctx.restore()
    }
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
