import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isError, parseId } from './contract'

// Server-only helpers for the thin routes under routes/api/bimbel.

/** `{ error, status }` results become JSON errors; anything else is returned as it is with `ok` as the status. */
export function reply(c: Context<Env>, result: unknown, ok: 200 | 201 = 200) {
  if (isError(result)) return c.json(result.errors ? { error: result.error, errors: result.errors } : { error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result as object, ok)
}

export const userId = (c: Context<Env>) => c.get('user').id

export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)

/** The URL parameters named in `names` as ids, or null when any is malformed (answer 400 with `badId`). */
export function ids<const N extends string>(c: Context<Env>, ...names: N[]): Record<N, number> | null {
  const result = {} as Record<N, number>
  for (const name of names) {
    const id = parseId(c.req.param(name))
    if (id === null) return null
    result[name] = id
  }
  return result
}

/** The `?cabang=` query: an id, `null` when absent, or `false` when malformed. */
export function branchQuery(c: Context<Env>): number | null | false {
  const value = c.req.query('cabang')
  if (value === undefined || value === '') return null
  return parseId(value) ?? false
}

/** The JSON body, or a 400 response. */
export async function body(c: Context<Env>): Promise<Record<string, unknown> | Response> {
  return (await jsonInput(c)) ?? c.json({ error: 'Isi permintaan tidak valid.' }, 400)
}

/** The query string of the request, for list endpoints that take `q`, `sort`, `page`, `size` and filters. */
export const search = (c: Context<Env>) => new URL(c.req.url).search
