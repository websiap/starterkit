// Worker-side Cloudflare R2 file helpers (`FILES` bucket).
// Validates MIME allowlist & magic bytes, uploads/streams files, and purges user-only files on `userDeleted`.

import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseFileUploadTarget, sanitizeFilename } from './contract'

/** Route-level bodyLimit cap: matches setting maximum (95 MB) plus multipart overhead. */
export const FILE_UPLOAD_LIMIT = { maxSize: 95 * 1024 * 1024 + 64 * 1024 }

export const UNSUPPORTED_FILE_ERROR = 'Ukuran atau jenis file tidak didukung.'

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

const BLOCKED_EXTENSIONS = new Set([
  'html',
  'htm',
  'xhtml',
  'svg',
  'js',
  'mjs',
  'cjs',
  'exe',
  'bat',
  'cmd',
  'sh',
  'msi',
  'php',
  'jsp',
  'asp',
  'aspx',
])

const MAGIC_CHECKS: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/jpeg': (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/gif': (b) => b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  'image/webp': (b) =>
    b.length >= 12
    && String.fromCharCode(...b.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...b.slice(8, 12)) === 'WEBP',
  'application/pdf': (b) => b.length >= 4 && String.fromCharCode(...b.slice(0, 4)) === '%PDF',
}

const INLINE_SAFE_MIME = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : ''
}

async function verifyMimeType(file: File, filename: string): Promise<string | null> {
  const ext = extensionOf(filename)
  if (ext && BLOCKED_EXTENSIONS.has(ext)) return null

  const declared = (file.type || '').toLowerCase().split(';')[0]!.trim()
  if (!ALLOWED_MIME_TYPES.has(declared)) return null

  const magicCheck = MAGIC_CHECKS[declared]
  if (magicCheck) {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    if (!magicCheck(head)) return null
  }
  return declared
}

function makeR2Key(prefix: string, filename: string): string {
  const safe = filename.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'berkas'
  return `${prefix}/${crypto.randomUUID()}-${safe}`
}

/** Handles `POST /api/alurkerja/files` (`multipart/form-data`). */
export async function handleFileUpload(c: Context<Env>): Promise<Response> {
  const user = c.get('user')!
  const form = await c.req.formData().catch(() => null)
  if (!form) return c.json({ error: 'Data unggahan tidak valid.' }, 400)

  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Pilih file yang akan diunggah.' }, 400)

  const target = parseFileUploadTarget(form)
  if (!target) return c.json({ error: 'Tempat menyimpan file tidak valid.' }, 400)

  const db = database(c.env)
  const prepared = await db.alurkerjaPrepareFileUpload(user.id, target)
  if (!prepared.ok) {
    return c.json({ error: prepared.error }, prepared.status as ContentfulStatusCode)
  }

  if (file.size <= 0) {
    return c.json({ error: UNSUPPORTED_FILE_ERROR }, 400)
  }
  if (file.size > prepared.data.maxBytes) {
    return c.json({ error: UNSUPPORTED_FILE_ERROR }, 413)
  }

  const filename = sanitizeFilename(file.name)
  const contentType = await verifyMimeType(file, filename)
  if (!contentType) {
    return c.json({ error: UNSUPPORTED_FILE_ERROR }, 400)
  }

  const r2Key = makeR2Key(prepared.data.r2Prefix, filename)
  await c.env.FILES.put(r2Key, await file.arrayBuffer(), {
    httpMetadata: { contentType },
  })

  const recorded = await db.alurkerjaRecordUploadedFile(user.id, target, {
    r2Key,
    filename,
    contentType,
    sizeBytes: file.size,
  })

  if (!recorded.ok) {
    await c.env.FILES.delete(r2Key)
    return c.json({ error: recorded.error }, recorded.status as ContentfulStatusCode)
  }

  return c.json(recorded.data, 201)
}

/** Handles `GET /api/alurkerja/files/:id` with strict DO access verification and streaming from R2. */
export async function handleFileDownload(c: Context<Env>, fileId: number): Promise<Response> {
  const user = c.get('user')!
  const access = await database(c.env).alurkerjaGetFileAccess(user.id, fileId)
  if (!access.ok) {
    return c.json({ error: access.error }, access.status as ContentfulStatusCode)
  }

  const object = await c.env.FILES.get(access.data.r2Key)
  if (!object) {
    return c.json({ error: 'File tidak ditemukan di penyimpanan.' }, 404)
  }

  const forceDownload = c.req.query('download') === '1'
  const disposition = !forceDownload && INLINE_SAFE_MIME.test(access.data.file.contentType) ? 'inline' : 'attachment'
  const encodedName = encodeURIComponent(access.data.file.filename)
  const asciiFallback = access.data.file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')

  const headers = new Headers()
  headers.set('Content-Type', access.data.file.contentType)
  headers.set('Content-Length', String(object.size))
  headers.set('Content-Disposition', `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Cache-Control', 'private, max-age=300')

  return new Response(object.body, { status: 200, headers })
}

/** Handles `DELETE /api/alurkerja/files/:id`: empties the field, and removes the file when nothing else refers to it (`deleteFile`). */
export async function handleFileDelete(c: Context<Env>, fileId: number, field?: { runId: number; widgetKey: string }): Promise<Response> {
  const user = c.get('user')!
  const result = await database(c.env).alurkerjaDeleteFile(user.id, fileId, field)
  if (!result.ok) {
    return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  }
  if (result.data.r2Key !== null) await c.env.FILES.delete(result.data.r2Key)
  return c.json({ deleted: result.data.deleted })
}

/** Worker `userDeleted` hook: purges all user-only R2 files under `users/<userId>/` and any orphan DB metadata. */
export async function deleteUserR2Files(env: Cloudflare.Env, userId: number): Promise<void> {
  const prefix = `users/${userId}/`
  for (let cursor: string | undefined, more = true; more;) {
    const page = await env.FILES.list({ prefix, cursor })
    if (page.objects.length) {
      await env.FILES.delete(page.objects.map((obj) => obj.key))
    }
    more = page.truncated
    cursor = page.truncated ? page.cursor : undefined
  }
  await database(env).alurkerjaCleanupDeletedUserFiles(userId)
}
