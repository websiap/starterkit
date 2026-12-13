// Images in R2 (binding FILES), from the Worker's routes: upload checks, storage under a random key, and serving.
// Copied from usecase/event's media.ts. The browser shrinks images before upload (image.ts), so the limit is
// small. Removing images nothing uses comes with the records that use them (products, Phase 2).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { DIGITAL_LIMITS, MEDIA_KEY } from './contract'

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
  if (!(file instanceof File)) return { error: c.json({ error: 'Kirim gambar pada field file.' }, 415) }
  return storeImageFile(c, file)
}

/** Stores one uploaded image file: checked by size and by its first bytes. */
export async function storeImageFile(c: Context<Env>, file: File): Promise<{ key: string } | { error: Response }> {
  if (file.size > MAX_IMAGE_BYTES) return { error: c.json({ error: 'Gambar lebih besar dari 2 MB.' }, 413) }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniff(bytes)
  if (!kind) return { error: c.json({ error: 'Gunakan gambar JPG, PNG, atau WebP.' }, 415) }
  const key = `m-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${kind}`
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: TYPES[kind], cacheControl: 'public, max-age=31536000, immutable' } })
  return { key }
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

/** A digital file for its buyer: a download under its own name, never cached by others. */
export async function serveDigital(c: Context<Env>, key: string, name: string): Promise<Response | null> {
  const object = await c.env.FILES.get(key)
  if (!object) return null
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return new Response(object.body, { headers: {
    'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size),
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  } })
}

/** Route option for a digital product's file: one file up to DIGITAL_LIMITS.bytes plus the form around it. */
export const digitalUpload = { maxSize: DIGITAL_LIMITS.bytes + 64 * 1024 }

/**
 * Stores a digital product's file (multipart field `file`) under a private key: /media never serves `d-` keys, only
 * the invoice's download route does, for a paid order. Any file type; the name is kept for the download.
 */
export async function storeDigitalFile(c: Context<Env>): Promise<{ key: string; name: string; size: number } | { error: Response }> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return { error: c.json({ error: 'Kirim file pada field file.' }, 415) }
  if (file.size === 0) return { error: c.json({ error: 'File kosong.' }, 422) }
  if (file.size > DIGITAL_LIMITS.bytes) return { error: c.json({ error: 'File lebih besar dari 25 MB. Unggah ke Google Drive atau layanan lain, lalu tambahkan sebagai link.' }, 413) }
  const name = file.name.replace(/[\u0000-\u001f\\/]/g, '').trim().slice(0, DIGITAL_LIMITS.name) || 'file'
  const key = `d-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  await c.env.FILES.put(key, file, { httpMetadata: { contentType: 'application/octet-stream' }, customMetadata: { name } })
  return { key, name, size: file.size }
}

/** Deletes images the database says nothing uses any more. A failed delete only leaves a stray file. */
export async function removeUnused(env: Cloudflare.Env, keys: string[]) {
  if (keys.length) await env.FILES.delete(keys).catch(() => undefined)
}
