// The bytes of images and audio in the private R2 bucket, for the Worker's routes. The type is read from the bytes, never
// from the name. The sniffing follows usecase/bukuwarga (file-store.ts), the ranges usecase/mizwala (media-http.ts).
import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { FILE_LIMITS, NO_FILES, TOO_LARGE, WRONG_TYPE, conflict, invalid, isError, missing, type AppError, type FileKind, type StoredFile } from './contract'

export function sniff(bytes: Uint8Array): { kind: FileKind; type: string } | null {
  const starts = (...values: number[]) => values.every((value, i) => bytes[i] === value)
  const ascii = (at: number, text: string) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))
  if (starts(0xff, 0xd8, 0xff)) return { kind: 'image', type: 'image/jpeg' }
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { kind: 'image', type: 'image/png' }
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return { kind: 'image', type: 'image/webp' }
  // An ID3 tag, or a frame of MPEG layer III.
  if (ascii(0, 'ID3') || (bytes[0] === 0xff && (bytes[1]! & 0xe6) === 0xe2)) return { kind: 'audio', type: 'audio/mpeg' }
  return ascii(4, 'ftyp') && ['M4A ', 'M4B ', 'mp42', 'mp41', 'isom', 'iso2', 'dash'].some(brand => ascii(8, brand)) ? { kind: 'audio', type: 'audio/mp4' } : null
}

export async function storeFile(c: Context<Env>, file: unknown, wanted: unknown): Promise<{ id: string; size: number; name: string } | AppError> {
  const bucket = c.env.FILES
  if (!bucket) return conflict(NO_FILES, 'no-files')
  if (wanted !== 'image' && wanted !== 'audio') return invalid('Pilih gambar atau audio.')
  if (!(file instanceof File) || !file.size) return invalid('Pilih file dulu.')
  if (file.size > FILE_LIMITS[wanted]) return { error: TOO_LARGE[wanted], status: 413 }
  const bytes = new Uint8Array(await file.arrayBuffer()), found = sniff(bytes)
  if (found?.kind !== wanted) return { error: WRONG_TYPE[wanted], status: 415 }
  const db = database(c.env), user = c.get('user').id, id = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const added = await db.ujianFileAdd(user, { id, ...found, size: bytes.length, name: file.name })
  if (isError(added)) return added
  try { await bucket.put(added.key, bytes, { httpMetadata: { contentType: found.type } }) } catch (error) {
    console.error('file upload failed', error)
    await db.ujianFileDrop(user, id)
    return { error: 'Penyimpanan file tidak menjawab. Coba lagi.', status: 502 }
  }
  return { id, size: bytes.length, name: file.name }
}

export function parseRange(header: string | null, size: number): { offset: number; length: number } | null | 'invalid' {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!header) return null
  if (!match || (!match[1] && !match[2])) return 'invalid'
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2])), end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end && start < size ? { offset: start, length: end - start + 1 } : 'invalid'
}

/** The bytes, or a part of them (an iPhone's audio player asks for ranges). A file never changes under its id. */
export async function serveFile(c: Context<Env>, file: StoredFile | AppError): Promise<Response> {
  if (isError(file)) return c.json({ error: file.error }, 404)
  const headers = new Headers({ 'Content-Type': file.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Robots-Tag': 'noindex' })
  const range = parseRange(c.req.header('Range') ?? null, file.size)
  if (range === 'invalid') { headers.set('Content-Range', `bytes */${file.size}`); return new Response(null, { status: 416, headers }) }
  const object = await c.env.FILES?.get(file.key, range ? { range } : undefined)
  if (!object) return c.json({ error: missing('File').error }, 404)
  headers.set('Content-Length', String(range ? range.length : file.size))
  if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`)
  return new Response(object.body, { status: range ? 206 : 200, headers })
}
