import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { youtubeId } from '@/features/lms/contract'
import { durationFromWatchPage } from '@/features/lms/youtube'

/**
 * `?url=<YouTube URL>` → `{ seconds }`, read from the video's watch page (YouTube offers no keyless API for it).
 * Admin only (under /api/admin). The page is fetched at a fixed address built from the parsed id, never the given URL.
 */
export const GET: Handler<Env> = async (c) => {
  const id = youtubeId(c.req.query('url') ?? '')
  if (!id) return c.json({ error: 'URL YouTube tidak valid.' }, 400)
  let html: string
  try {
    const response = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      headers: { 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) return c.json({ error: 'Halaman YouTube tidak bisa dibuka.' }, 502)
    html = await response.text()
  } catch {
    return c.json({ error: 'Halaman YouTube tidak bisa dibuka.' }, 502)
  }
  const seconds = durationFromWatchPage(html)
  return seconds === null ? c.json({ error: 'Durasi video tidak ditemukan.' }, 422) : c.json({ seconds })
}
