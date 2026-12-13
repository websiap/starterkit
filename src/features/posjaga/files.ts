// Photos and recordings in R2 (binding FILES), from the Worker's routes: upload checks, storage, and serving.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { MAX_AUDIO_BYTES, MAX_PHOTO_BYTES, MAX_THUMB_BYTES, UUID, isFileOwner, type FileInput } from './contract'
import { otherAccount } from './http'

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to))

/** The type from the first bytes: what the browser declared is not trusted. */
export function sniff(bytes: Uint8Array, kind: 'photo' | 'audio'): string | null {
  if (kind === 'photo') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg' : null
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm'
  if (ascii(bytes, 4, 8) === 'ftyp') return 'audio/mp4'
  if (ascii(bytes, 0, 4) === 'OggS') return 'audio/ogg'
  return null
}

/**
 * Stores one file of an officer's record: `file`, for a photo its `thumb`, and the fields of `FileInput` with the
 * `user_id` that made it. Sending the same file again answers ok and stores nothing.
 */
export async function upload(c: Context<Env>, id: string): Promise<Response> {
  const form = await c.req.formData().catch(() => null)
  if (!form) return c.json({ error: 'Kirim file sebagai formulir.' }, 400)
  const refused = otherAccount(c, form.get('user_id'))
  if (refused) return refused
  const [kind, owner_type, owner_id, shift_id, file, thumb] = ['kind', 'owner_type', 'owner_id', 'shift_id', 'file', 'thumb'].map((key) => form.get(key))
  if ((kind !== 'photo' && kind !== 'audio') || !isFileOwner(owner_type) || typeof owner_id !== 'string' || !UUID.test(owner_id)
    || typeof shift_id !== 'string' || !UUID.test(shift_id) || !(file instanceof File) || (kind === 'audio' && owner_type !== 'incident')) {
    return c.json({ error: 'Data file tidak lengkap.' }, 400)
  }
  if (kind === 'photo' && !(thumb instanceof File)) return c.json({ error: 'Gambar kecil belum ada.' }, 400)
  if (file.size > (kind === 'photo' ? MAX_PHOTO_BYTES : MAX_AUDIO_BYTES) || (thumb instanceof File && thumb.size > MAX_THUMB_BYTES)) return c.json({ error: 'File terlalu besar.' }, 413)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const small = kind === 'photo' ? new Uint8Array(await (thumb as File).arrayBuffer()) : null
  const mime = sniff(bytes, kind)
  if (!mime || (small && !sniff(small, 'photo'))) return c.json({ error: kind === 'photo' ? 'Gunakan foto JPG.' : 'Format rekaman tidak didukung.' }, 415)

  const input: FileInput = { id, kind, owner_type, owner_id, shift_id }
  const user = c.get('user').id
  const checked = await database(c.env).posjagaCheckFile(user, input)
  if (!checked.ok) return c.json({ error: checked.error }, checked.status)
  if (checked.existing) return c.json({ id })

  const key = `${kind}/${crypto.randomUUID()}`
  const keys = small ? [key, `${key}-thumb`] : [key]
  let stored = false
  try {
    await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } })
    if (small) await c.env.FILES.put(keys[1]!, small, { httpMetadata: { contentType: 'image/jpeg' } })
    const saved = await database(c.env).posjagaSaveFile(user, { ...input, r2_key: key, thumb_key: keys[1] ?? null, mime, size: bytes.length })
    stored = saved.ok && !saved.existing
    return saved.ok ? c.json({ id }, 201) : c.json({ error: saved.error }, saved.status)
  } finally {
    if (!stored) await c.env.FILES.delete(keys)
  }
}

/** One `bytes=` range within `size`, undefined without a (single) range, null when it cannot be satisfied. */
export function parseRange(header: string | undefined, size: number): { offset: number; length: number } | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return undefined
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start > end || start >= size ? null : { offset: start, length: end - start + 1 }
}

/** A file this user may read, whole or the range asked for (iPhones need ranges to play audio); null otherwise. */
export async function serve(c: Context<Env>, id: string): Promise<Response | null> {
  const user = c.get('user')
  const file = await database(c.env).posjagaFile(user.id, user.role === 'admin', id)
  if (!file) return null
  const thumb = c.req.query('thumb') !== undefined && file.thumb_key
  const headers = new Headers({
    'Content-Type': thumb ? 'image/jpeg' : file.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline', ...(thumb ? {} : { 'Accept-Ranges': 'bytes' }),
  })
  const range = thumb ? undefined : parseRange(c.req.header('Range'), file.size)
  if (range === null) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${file.size}` } })
  const object = await c.env.FILES.get(thumb || file.r2_key, range ? { range } : undefined)
  if (!object) return null
  headers.set('Content-Length', String(range ? range.length : object.size))
  if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`)
  return new Response(object.body, { status: range ? 206 : 200, headers })
}

/** Deletes objects nothing points to any more (R2 takes 1,000 keys at a time). A failure leaves an unreachable object, so it is only logged. */
export async function removeObjects(env: Cloudflare.Env, keys: string[]): Promise<void> {
  try {
    for (let from = 0; from < keys.length; from += 1000) await env.FILES.delete(keys.slice(from, from + 1000))
  } catch (error) { console.error('posjaga: files of a deleted report are still in R2', error) }
}
