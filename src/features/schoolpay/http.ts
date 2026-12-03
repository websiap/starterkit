import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isError, parseId } from './contract'

// Server-only helpers for the thin routes under routes/api/schoolpay.

/** `{ error, status }` results become JSON errors; anything else is returned as it is with `ok` as the status. */
export function reply(c: Context<Env>, result: unknown, ok: 200 | 201 = 200) {
  if (isError(result)) return c.json(result.errors ? { error: result.error, errors: result.errors } : { error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result as object, ok)
}

export const userId = (c: Context<Env>) => c.get('user').id

/** The URL parameter `name` as an id, or null when malformed (answer 400 with `badId`). */
export const idParam = (c: Context<Env>, name = 'id') => parseId(c.req.param(name))
export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)

/** The JSON body, or a 400 response. */
export async function body(c: Context<Env>): Promise<Record<string, unknown> | Response> {
  return (await jsonInput(c)) ?? c.json({ error: 'Isi permintaan tidak valid.' }, 400)
}

/** The query string of the request, for list endpoints that take `q`, `sort`, `page`, `size` and filters. */
export const search = (c: Context<Env>) => new URL(c.req.url).search

/** The `?tahun=` query: an id, `null` when absent, or `false` when malformed. */
export function yearQuery(c: Context<Env>): number | null | false {
  const value = c.req.query('tahun')
  if (value === undefined || value === '') return null
  return parseId(value) ?? false
}
