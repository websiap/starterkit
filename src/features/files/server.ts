import { database } from '@/server/db'
import { JPEG_DATA_URL_PREFIX } from './contract'

// Runs in the Worker, not inside Db: R2 is asynchronous, and Durable Object SQL transactions must not await.
// The database stores only the object key; routes decide who may read a file.

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]

/**
 * Decodes a `data:image/jpeg;base64,…` string. The size is checked before decoding, and the bytes must start with the
 * JPEG signature (the claimed type is not trusted). Returns null for anything else.
 */
export function parseJpegDataUrl(value: unknown, maxBytes: number): Uint8Array | null {
  if (typeof value !== 'string' || !value.startsWith(JPEG_DATA_URL_PREFIX)) return null
  const base64 = value.slice(JPEG_DATA_URL_PREFIX.length)
  if (base64.length === 0 || base64.length > Math.ceil(maxBytes / 3) * 4) return null
  let binary: string
  try { binary = atob(base64) } catch { return null }
  if (binary.length === 0 || binary.length > maxBytes) return null
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return JPEG_SIGNATURE.every((byte, index) => bytes[index] === byte) ? bytes : null
}

/** Stores the image under a random key (never chosen by the client) and returns the key. */
export async function storeJpeg(bucket: R2Bucket, folder: string, bytes: Uint8Array): Promise<string> {
  const key = `${folder}/${crypto.randomUUID()}.jpg`
  await bucket.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
  return key
}

/**
 * Deletes the R2 objects whose rows are gone (the `photo_trash` queue, filled by triggers). It never throws: what could not be
 * deleted stays queued for the next call, and the change that queued it has already succeeded.
 */
export async function emptyPhotoTrash(env: Cloudflare.Env): Promise<void> {
  const db = database(env)
  try {
    for (;;) {
      const batch = await db.absensiPhotoTrash()
      if (!batch.length) return
      await env.FILES.delete(batch.map((photo) => photo.key))
      await db.absensiForgetPhotoTrash(batch.at(-1)!.id)
    }
  } catch (error) { console.error('Photo cleanup failed; it is retried after the next deletion.', error) }
}

/** Streams a stored image, or 404 if the object is gone. Inline, never sniffed, private to the logged-in browser. */
export async function jpegResponse(bucket: R2Bucket, key: string): Promise<Response | null> {
  const object = await bucket.get(key)
  if (!object) return null
  return new Response(object.body, { headers: { 'Content-Type': 'image/jpeg', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' } })
}
