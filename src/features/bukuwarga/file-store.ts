import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { BAD_PHOTO, MAX_PHOTO, invalid, isError, type AppError, type StoredFile } from './contract'

// Photos in the private R2 bucket, for the Worker's routes. The type is read from the bytes, never from the name.

function sniff(bytes: Uint8Array): string | null {
  const starts = (...values: number[]) => values.every((value, i) => bytes[i] === value)
  const ascii = (at: number, text: string) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  return ascii(0, 'RIFF') && ascii(8, 'WEBP') ? 'image/webp' : null
}

/** The `upload` size of a route that takes one photo with a few fields. */
export const PHOTO_UPLOAD = { maxSize: MAX_PHOTO + 64 * 1024 }

/** Checks and stores `photo`, then runs `save` with it. When `save` refuses or throws, the photo is removed again. */
export async function withPhoto<T>(c: Context<Env>, photo: unknown, save: (file: StoredFile) => Promise<unknown>): Promise<T | AppError> {
  if (!(photo instanceof File) || !photo.size) return invalid('Pilih foto.')
  const bytes = photo.size > MAX_PHOTO ? null : new Uint8Array(await photo.arrayBuffer()), type = bytes && sniff(bytes)
  if (!bytes || !type) return { error: BAD_PHOTO, status: photo.size > MAX_PHOTO ? 413 : 415 }
  // The day in front lets `sweep` look at a few days only; the rest says nothing about the photo.
  const key = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}`
  await c.env.PRIVATE_FILES.put(key, bytes, { httpMetadata: { contentType: type } })
  let saved: T | AppError
  try { saved = await save({ key, type, size: bytes.length }) as T | AppError } catch (error) { await c.env.PRIVATE_FILES.delete(key); throw error }
  if (isError(saved)) await c.env.PRIVATE_FILES.delete(key)
  else c.executionCtx.waitUntil(sweep(c.env).catch(error => console.error('photo sweep failed', error)))
  return saved
}

let swept = ''
/** Once a day: removes photos of one to three days ago that no record refers to (the Worker stopped between the upload and the record). Older ones are never touched. */
export async function sweep(env: Env['Bindings'], now = Date.now()) {
  const day = (ago: number) => new Date(now - ago * 86_400_000).toISOString().slice(0, 10)
  if (swept === day(0)) return
  swept = day(0)
  // Yesterday in UTC may be minutes ago, so start a day earlier.
  for (const prefix of [day(2), day(3)]) {
    const { objects } = await env.PRIVATE_FILES.list({ prefix: `${prefix}/` })
    if (!objects.length) continue
    const unknown = await database(env).bukuwargaFilesUnknown(objects.map(object => object.key))
    if (unknown.length) await env.PRIVATE_FILES.delete(unknown)
  }
}

/** The photo itself, or 404: never cached by others, never sniffed, never run. */
export async function photoResponse(c: Context<Env>, file: StoredFile | AppError) {
  const object = isError(file) ? null : await c.env.PRIVATE_FILES.get(file.key)
  if (isError(file) || !object) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  return new Response(object.body, { headers: {
    'Content-Type': file.type, 'Content-Length': String(file.size), 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  } })
}
