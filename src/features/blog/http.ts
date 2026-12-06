// Worker-side helpers shared by the blog's API routes: turning Durable Object results into responses with Indonesian
// messages (SPEC §3: field errors are `{ error, fields }` with status 400; a stale write is 409 with the current row).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { FieldErrors } from './contract'

export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const fieldErrors = (c: Context<Env>, fields: FieldErrors) => c.json({ error: 'Periksa isian yang ditandai.', fields }, 400)

/** The JSON body of a write, or null when it is not an object. */
export async function jsonBody(c: Context<Env>): Promise<Record<string, unknown> | null> {
  const body = await c.req.json().catch(() => null) as unknown
  return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null
}

type Result<K extends string, T> = ({ [P in K]: T } | { errors: FieldErrors } | { conflict: unknown }) | null

/** Maps a write result to a response: the saved record, 400 field errors, 409 with the current record, or 404. */
export function writeResponse<K extends string, T>(c: Context<Env>, key: K, result: Result<K, T>, missing: string, status: 200 | 201 = 200) {
  if (!result) return c.json({ error: missing }, 404)
  if ('errors' in result) return fieldErrors(c, result.errors)
  if ('conflict' in result) return c.json({ error: 'Data ini sudah diubah sejak dibuka. Muat ulang untuk melihat versi terbaru, lalu simpan lagi.', current: result.conflict }, 409)
  return c.json((result as Record<K, T>)[key], status)
}
