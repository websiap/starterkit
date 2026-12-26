// Rules of the basic blocks (SPEC 5). Runs in the Durable Object and the Worker (the text block is sanitized with
// HTMLRewriter); the editor shows the messages it returns.
import { LIMITS, LINK_LAYOUTS, MEDIA_KEY, MESSAGES, type BasicBlockType, type BlockData, type LinkLayout, type Result, type VideoBlockData } from './contract'
import { formHtml, typedHtml } from './description'
import { hasContent, sanitizeHtml } from './sanitize'

type Raw = Record<string, unknown>
const fail = (error: string) => ({ ok: false, error }) as const
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** An http(s) address with a host, as given, or null. */
export function httpUrl(value: unknown): string | null {
  const raw = text(value)
  if (raw.length > LIMITS.url || !/^https?:\/\//i.test(raw) || /[\u0000-\u001f\u007f\s]/.test(raw)) return null
  try {
    const url = new URL(raw)
    return url.hostname && !url.username && !url.password ? raw : null
  } catch { return null }
}

/** The provider and id of a YouTube or TikTok video address, or null. */
export function parseVideo(value: unknown): Omit<VideoBlockData, 'url'> | null {
  const raw = httpUrl(value)
  if (!raw) return null
  const url = new URL(raw)
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  const youtubeId = /^[\w-]{11}$/
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1)
    return youtubeId.test(id) ? { provider: 'youtube', videoId: id } : null
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = url.pathname === '/watch' ? url.searchParams.get('v') ?? '' : /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? ''
    return youtubeId.test(id) ? { provider: 'youtube', videoId: id } : null
  }
  if (host === 'tiktok.com') {
    const id = /^\/@[\w.-]+\/video\/(\d{8,25})\/?$/.exec(url.pathname)?.[1] ?? /^\/embed(?:\/v2)?\/(\d{8,25})\/?$/.exec(url.pathname)?.[1]
    return id ? { provider: 'tiktok', videoId: id } : null
  }
  return null
}

/** The key of an image stored by the upload route, '' when none was given, or null. */
function fileKey(value: unknown): string | null {
  const key = text(value)
  return key === '' || MEDIA_KEY.test(key) ? key : null
}

function title(value: unknown, required: boolean): Result<string> {
  const t = text(value)
  if (required && !t) return fail(MESSAGES.titleRequired)
  if (t.length > LIMITS.title) return fail(MESSAGES.titleTooLong)
  return { ok: true, value: t }
}

/** '' or a hex colour (`#rgb` or `#rrggbb`), lower case. */
function color(value: unknown): string | null {
  const c = text(value).toLowerCase()
  return c === '' || /^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(c) ? c : null
}

/**
 * Reads and checks the data of a basic block. The text block's HTML comes back sanitized; typed text counts as in a
 * description (SPEC 25). `stored`: the HTML the text block has now, kept as it is when the form sends it back unchanged.
 */
export async function readBlockData<T extends BasicBlockType>(type: T, raw: Raw, stored?: string | null): Promise<Result<BlockData[T]>>
export async function readBlockData(type: BasicBlockType, raw: Raw, stored: string | null = null): Promise<Result<BlockData[BasicBlockType]>> {
  switch (type) {
    case 'image': {
      const imageKey = fileKey(raw.imageKey)
      if (!imageKey) return fail(MESSAGES.imageRequired)
      const t = title(raw.title, false)
      if (!t.ok) return t
      const url = text(raw.url) === '' ? '' : httpUrl(raw.url)
      if (url === null) return fail(MESSAGES.url)
      return { ok: true, value: { imageKey, title: t.value, url } }
    }
    case 'text': {
      const given = typeof raw.html === 'string' ? raw.html : ''
      const kept = stored !== null && (given === stored || given === formHtml(stored)) ? stored : null
      if (kept === null && given.length > LIMITS.html) return fail(MESSAGES.textTooLong)
      const html = await sanitizeHtml(kept ?? typedHtml(given))
      if (!hasContent(html)) return fail(MESSAGES.textRequired)
      if (html.length > LIMITS.html) return fail(MESSAGES.textTooLong)
      const textColor = color(raw.color), background = color(raw.background)
      if (textColor === null || background === null) return fail(MESSAGES.color)
      return { ok: true, value: { html, color: textColor, background } }
    }
    case 'link': {
      const t = title(raw.title, true)
      if (!t.ok) return t
      const url = httpUrl(raw.url)
      if (!url) return fail(MESSAGES.url)
      const thumbnailKey = fileKey(raw.thumbnailKey)
      if (thumbnailKey === null) return fail(MESSAGES.imageRequired)
      const layout = (raw.layout ?? 'default') as LinkLayout
      if (!LINK_LAYOUTS.includes(layout)) return fail(MESSAGES.layout)
      return { ok: true, value: { title: t.value, url, thumbnailKey, layout } }
    }
    case 'video': {
      const video = parseVideo(raw.url)
      if (!video) return fail(MESSAGES.video)
      return { ok: true, value: { url: text(raw.url), ...video } }
    }
    case 'social':
      return { ok: true, value: {} }
    default:
      return fail(MESSAGES.type)
  }
}

/** A block's show window, in epoch milliseconds; either end may be open (null). */
export function readWindow(from: unknown, until: unknown): Result<{ showFrom: number | null; showUntil: number | null }> {
  const time = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : NaN)
  const showFrom = time(from), showUntil = time(until)
  if (Number.isNaN(showFrom) || Number.isNaN(showUntil)) return fail(MESSAGES.window)
  if (showFrom !== null && showUntil !== null && showUntil <= showFrom) return fail(MESSAGES.window)
  return { ok: true, value: { showFrom, showUntil } }
}

/** Whether a block shows now: visible, and now inside its window. */
export const blockShows = (block: { visible: number | boolean; show_from: number | null; show_until: number | null }, now: number) =>
  Boolean(block.visible) && (block.show_from === null || block.show_from <= now) && (block.show_until === null || now < block.show_until)
