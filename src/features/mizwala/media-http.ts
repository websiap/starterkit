// Serving a stored file from R2 with Range support (video elements ask for ranges). Ids never change content, so a
// response may be cached for a year.
import { PART_SIZE, partCount, partLength } from './lib/media'

export function parseRange(header: string | null, size: number): { offset: number; length: number } | null | 'invalid' {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return 'invalid'
  let start: number, end: number
  if (!match[1]) { const suffix = Number(match[2]); start = Math.max(0, size - suffix); end = size - 1 }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1 }
  return start <= end && start < size ? { offset: start, length: end - start + 1 } : 'invalid'
}

export async function serveMedia(bucket: R2Bucket, file: { key: string; mime: string; size: number }, request: Request): Promise<Response> {
  const headers = new Headers({ 'Content-Type': file.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' })
  const range = parseRange(request.headers.get('Range'), file.size)
  if (range === 'invalid') { headers.set('Content-Range', `bytes */${file.size}`); return new Response(null, { status: 416, headers }) }
  const object = await bucket.get(file.key, range ? { range } : undefined)
  if (!object) return Response.json({ error: 'File tidak ditemukan.' }, { status: 404 })
  if (range) {
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`)
    headers.set('Content-Length', String(range.length))
    return new Response(object.body, { status: 206, headers })
  }
  headers.set('Content-Length', String(file.size))
  return new Response(object.body, { status: 200, headers })
}

