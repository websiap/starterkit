import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { Caller } from './contract'

// Helpers for the mailbox's API routes (a file under routes/ would be served as a route).

/** Who is asking, from the session. server.ts checks the role where an action is admin-only. */
export const caller = (c: Context<Env>): Caller => ({ id: c.get('user').id, admin: c.get('user').role === 'admin' })

export const missingEmail = (c: Context<Env>) => c.json({ error: 'Email tidak ditemukan.' }, 404)
/** The row is there, its file is not (after a restore). */
export const missingFile = (c: Context<Env>) => c.json({ error: 'File ini sudah tidak ada di penyimpanan.' }, 404)
export const missingAlias = (c: Context<Env>) => c.json({ error: 'Alamat tidak ditemukan.' }, 404)
export const missingLabel = (c: Context<Env>) => c.json({ error: 'Label tidak ditemukan.' }, 404)
export const forbidden = (c: Context<Env>) => c.json({ error: 'Hanya admin yang mengelola alamat.' }, 403)
export const badRequest = (c: Context<Env>, error: string) => c.json({ error }, 400)

/** `Content-Disposition: attachment` for a name from the sender: control characters and quotes out, the full name in `filename*`. */
export function attachmentHeader(filename: string): string {
  const plain = filename.replace(/[^\x20-\x7e]|["\\;]/g, '_') || 'lampiran'
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase())}`
}
