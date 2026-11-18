// Files in R2 (binding FILES), from the Worker's routes: storing an upload under its room's key, and serving a file
// to someone the Durable Object said may see it. The declared type of an image is checked against its first bytes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { userIdOf } from './http'
import { messageFileInput } from './contract-comm'
import { fileKey, fileName, fileTarget, objectKey, type FileInfo } from './contract-tasks'

/** Route option: the largest upload the setting allows (95 MB) plus the form around it. */
export const fileUpload = { maxSize: 95 * 1024 * 1024 + 64 * 1024 }

const IMAGE_MAGIC: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/gif': b => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46,
  'image/webp': b => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP',
}

/** The type to store: a declared image type only when the bytes agree; anything unusual becomes binary. */
async function storedType(file: File): Promise<string> {
  const declared = file.type.toLowerCase().split(';')[0]!.trim()
  const magic = IMAGE_MAGIC[declared]
  if (magic) return magic(new Uint8Array(await file.slice(0, 12).arrayBuffer())) ? declared : 'application/octet-stream'
  if (declared.startsWith('image/')) return 'application/octet-stream'
  return /^[\w.+-]+\/[\w.+-]+$/.test(declared) && declared.length <= 100 ? declared : 'application/octet-stream'
}

/** Stores the `file` field of a multipart request for `targetType`/`targetId`; answers the new attachment. */
export async function storeUpload(c: Context<Env>): Promise<Response> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Kirim berkas pada field file.' }, 400)
  const target = fileTarget(form?.get('targetType'), form?.get('targetId'))
  if ('error' in target) return c.json({ error: target.error }, 400)
  const db = database(c.env)
  const userId = userIdOf(c)
  const prepared = await db.ruangtimPrepareUpload(userId, target)
  if ('error' in prepared) return c.json({ error: prepared.error }, prepared.status as 403)
  if (file.size === 0) return c.json({ error: 'Berkas kosong.' }, 400)
  if (file.size > prepared.maxBytes) return c.json({ error: `Berkas lebih besar dari ${Math.round(prepared.maxBytes / 1024 / 1024)} MB.` }, 413)
  const name = fileName(file.name) ?? 'berkas'
  const mimeType = await storedType(file)
  const key = fileKey(prepared.roomId, name)
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: mimeType } })
  const added = await db.ruangtimAddFile(userId, target, { key, name, mimeType, size: file.size })
  if ('error' in added) {
    await c.env.FILES.delete(key)
    return c.json({ error: added.error }, added.status as 403)
  }
  return c.json(added satisfies FileInfo, 201)
}

/** Stores the `file` field of a multipart request as a chat message (a file or a voice note) in conversation `id`. */
export async function storeMessageFile(c: Context<Env>, conversationId: number): Promise<Response> {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!form || !(file instanceof File)) return c.json({ error: 'Kirim berkas pada field file.' }, 400)
  const input = messageFileInput(form)
  if ('error' in input) return c.json({ error: input.error }, 400)
  const db = database(c.env)
  const userId = userIdOf(c)
  const prepared = await db.ruangtimPrepareMessageUpload(userId, conversationId)
  if ('error' in prepared) return c.json({ error: prepared.error }, prepared.status as 403)
  if (file.size === 0) return c.json({ error: 'Berkas kosong.' }, 400)
  if (file.size > prepared.maxBytes) return c.json({ error: `Berkas lebih besar dari ${Math.round(prepared.maxBytes / 1024 / 1024)} MB.` }, 413)
  const name = fileName(file.name) ?? (input.voice ? 'pesan-suara.webm' : 'berkas')
  const mimeType = await storedType(file)
  const key = objectKey(prepared.prefix, name)
  await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: mimeType } })
  const sent = await db.ruangtimSendFileMessage(userId, conversationId, input, { key, name, mimeType, size: file.size })
  if ('error' in sent) {
    await c.env.FILES.delete(key)
    return c.json({ error: sent.error }, sent.status as 403)
  }
  return c.json(sent, 201)
}

/** Shown (or played) in the page: images, PDFs, and audio (voice notes). Everything else downloads. */
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/(webm|ogg|mpeg|mp4|aac|wav|x-m4a))$/

/** A file for someone who may see it; `?unduh=1` always downloads. */
export async function serveFile(c: Context<Env>, fileId: number): Promise<Response> {
  const found = await database(c.env).ruangtimFile(userIdOf(c), fileId)
  if ('error' in found) return c.json({ error: found.error }, found.status as 404)
  const object = await c.env.FILES.get(found.key)
  if (!object) return c.json({ error: 'Berkas tidak ditemukan.' }, 404)
  const inline = INLINE.test(found.mimeType) && c.req.query('unduh') !== '1'
  const headers = new Headers({
    'Content-Type': inline ? found.mimeType : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(found.name)}`,
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    // A file never runs as part of the site.
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
  })
  if (object.size) headers.set('Content-Length', String(object.size))
  return new Response(object.body, { headers })
}
