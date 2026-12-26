// Addresses of links and videos (SPEC 5), shared by the video block and a product's video (SPEC 26). Browser-safe.
import { LIMITS, type VideoBlockData } from './contract'

/** A video's place at its provider: what the embed needs. */
export type Video = Omit<VideoBlockData, 'url'>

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
export function parseVideo(value: unknown): Video | null {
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
