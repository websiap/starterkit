// Images in R2 (binding FILES), from the Worker's routes: upload checks, storage under a random key, and serving.
// Copied from shopkit's media.ts (itself from usecase/event), with GIF added (SPEC 5). The browser shrinks JPG, PNG,
// and WebP before upload (image.ts); a GIF is sent as is, to keep its animation. Removing images nothing uses comes
// with the records that use them.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { LIMITS, MEDIA_KEY, MESSAGES } from './contract'
import { PRODUCT_LIMITS, PRODUCT_MESSAGES } from './product'

/** Route option for multipart uploads: one image plus the form around it. */
export const imageUpload = { maxSize: LIMITS.imageBytes + 64 * 1024 }

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif' } as const
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to))

/** The image's kind from its first bytes (the declared type is not trusted). */
function sniff(bytes: Uint8Array): keyof typeof TYPES | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'webp'
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif'
  return null
}

/** Stores the `file` field of a multipart request. Returns its key, or a response explaining why not. */
export async function storeImage(c: Context<Env>): Promise<{ key: string } | { error: Response }> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return { error: c.json({ error: MESSAGES.imageMissing }, 415) }
  if (file.size > LIMITS.imageBytes) return { error: c.json({ error: MESSAGES.imageTooLarge }, 413) }
  const key = await putImage(c.env, new Uint8Array(await file.arrayBuffer()))
  return key ? { key } : { error: c.json({ error: MESSAGES.imageType }, 415) }
}

/** Stores an image under a random key; null when the bytes are not an image we serve. */
export async function putImage(env: Cloudflare.Env, bytes: Uint8Array): Promise<string | null> {
  const kind = sniff(bytes)
  if (!kind) return null
  const key = `m-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${kind}`
  await env.FILES.put(key, bytes, { httpMetadata: { contentType: TYPES[kind], cacheControl: 'public, max-age=31536000, immutable' } })
  return key
}

/** A body's bytes, or null past `limit` (the download stops there). Copied from the blog's media/http.ts. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array()
  const reader = body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) { await reader.cancel(); return null }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength }
  return bytes
}

/** An image by key, cached for a year (keys never change content). */
export async function serveImage(c: Context<Env>, key: string): Promise<Response | null> {
  if (!MEDIA_KEY.test(key)) return null
  const object = await c.env.FILES.get(key)
  if (!object) return null
  const headers = new Headers()
  object.writeHttpMetadata(headers)
  headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(object.body, { headers })
}

/** Route option for a digital product's file: one file up to 25 MB plus the form around it. */
export const digitalUpload = { maxSize: PRODUCT_LIMITS.fileBytes + 64 * 1024 }

/**
 * Stores a digital product's file (multipart field `file`) under a private key: /media never serves `d-` keys; only a
 * buyer's download does (phase 5). Any file type; the name is kept for the download. Copied from shopkit's media.ts.
 */
export async function storeDigitalFile(c: Context<Env>): Promise<{ key: string; name: string; size: number } | { error: Response }> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return { error: c.json({ error: 'Kirim file pada field file.' }, 415) }
  if (file.size === 0) return { error: c.json({ error: 'File kosong.' }, 422) }
  if (file.size > PRODUCT_LIMITS.fileBytes) return { error: c.json({ error: PRODUCT_MESSAGES.fileTooLarge }, 413) }
  const name = file.name.replace(/[\u0000-\u001f\\/]/g, '').trim().slice(0, PRODUCT_LIMITS.fileName) || 'file'
  const key = `d-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  await c.env.FILES.put(key, file, { httpMetadata: { contentType: 'application/octet-stream' }, customMetadata: { name } })
  return { key, name, size: file.size }
}

/** Deletes images the database says nothing uses any more. A failed delete only leaves a stray file. */
export async function removeUnused(env: Cloudflare.Env, keys: string[]) {
  if (keys.length) await env.FILES.delete(keys).catch(() => undefined)
}
