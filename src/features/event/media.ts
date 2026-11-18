// Images in R2 (binding FILES), from the Worker's routes: upload checks, storage under a random key, serving, and
// deleting files nothing uses. The browser shrinks images before upload (app/image.ts), so the limit is small.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { MEDIA_KEY } from './contract'

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
/** Route option for multipart uploads: one image plus the form around it. */
export const imageUpload = { maxSize: MAX_IMAGE_BYTES + 64 * 1024 }

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' } as const

/** The image's kind from its first bytes (the declared type is not trusted). */
function sniff(bytes: Uint8Array): keyof typeof TYPES | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'webp'
  return null
}

/** Stores the `file` field of a multipart request. Returns its key, or a response explaining why not. */
export async function storeImage(c: Context<Env>): Promise<{ key: string } | { error: Response }> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return { error: c.json({ error: 'Kirim gambar pada field file.' }, 400) }
  if (file.size > MAX_IMAGE_BYTES) return { error: c.json({ error: 'Gambar lebih besar dari 2 MB.' }, 413) }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniff(bytes)
  if (!kind) return { error: c.json({ error: 'Gunakan gambar JPG, PNG, atau WebP.' }, 415) }
  const key = `m-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${kind}`
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: TYPES[kind], cacheControl: 'public, max-age=31536000, immutable' } })
  return { key }
}

/** Deletes the given keys that no event or organizer setting uses any more. */
export async function removeUnused(c: Context<Env>, keys: (string | null | undefined)[]) {
  const candidates = keys.filter((k): k is string => !!k && MEDIA_KEY.test(k))
  if (!candidates.length) return
  const unused = await database(c.env).eventUnusedMedia(candidates)
  if (unused.length) await c.env.FILES.delete(unused)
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
