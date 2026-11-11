import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { parseId } from './contract'

// Server-only helpers for the thin resto routes under src/routes/api/resto and src/routes/api/admin/resto.

/** Maps `{ error, status }` results to JSON errors; everything else is returned as-is with `ok` as the status. */
export function reply(c: Context<Env>, result: unknown, ok: 200 | 201 = 200) {
  if (result && typeof result === 'object' && 'error' in result && 'status' in result) {
    const { error, status, current } = result as { error: string; status: number; current?: unknown }
    return c.json(current === undefined ? { error } : { error, current }, status as ContentfulStatusCode)
  }
  return c.json(result as object, ok)
}

/** The URL parameters named in `names` as ids, or null when any is malformed (answer 400). */
export function ids<const N extends string>(c: Context<Env>, ...names: N[]): Record<N, number> | null {
  const result = {} as Record<N, number>
  for (const name of names) {
    const id = parseId(c.req.param(name))
    if (id === null) return null
    result[name] = id
  }
  return result
}

export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
