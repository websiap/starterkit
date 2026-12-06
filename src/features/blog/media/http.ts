// Worker-side media: storing uploaded bytes (admin upload, agent upload, URL import) and serving them from R2.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { cleanFileName, MEDIA_MAX_BYTES, SIZE_ERROR, sniffImage, TYPE_ERROR, type MediaItem } from './contract'
import type { MediaObject } from './server'

/**
 * Checks the bytes (SPEC §1: an allowed image by its bytes, at most 5 MB) and stores them: the R2 object first, the
 * record second. When the record cannot be written, the object is deleted.
 */
export async function storeImage(env: Cloudflare.Env, bytes: Uint8Array, fileName: string, alt: string, userId: number | null): Promise<{ item: MediaItem } | { error: string; status: 413 | 415 }> {
  if (bytes.length > MEDIA_MAX_BYTES) return { error: SIZE_ERROR, status: 413 }
  const contentType = bytes.length ? sniffImage(bytes) : null
  if (!contentType) return { error: TYPE_ERROR, status: 415 }
  const key = `media/${crypto.randomUUID()}`
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType } })
  try {
    const object: MediaObject = { key, contentType, fileName: cleanFileName(fileName), size: bytes.length }
    return { item: await database(env).blogCreateMedia(object, alt, userId) }
  } catch (error) {
    await env.MEDIA.delete(key)
    throw error
  }
}

/** The object's bytes, or null when R2 no longer has them (see docs/blog/RECOVERY.md). */
export async function mediaResponse(c: Context<Env>, object: MediaObject, cacheControl: string): Promise<Response | null> {
  const stored = await c.env.MEDIA.get(object.key)
  if (!stored) return null
  return new Response(stored.body, {
    headers: {
      'Content-Type': object.contentType,
      'Content-Length': String(stored.size),
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      ETag: stored.httpEtag,
    },
  })
}

/**
 * Reads a body up to `limit` bytes. Null when it is longer: reading stops there, so a large body is never held in full.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, limit = MEDIA_MAX_BYTES): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array()
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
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
