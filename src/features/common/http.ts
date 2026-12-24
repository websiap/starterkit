import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { isFailure, type Failure } from './contract'

/** Maps a server result to JSON: failures use their own status, successes use `status`. */
export function respond<T extends object>(c: Context<Env>, result: T | Failure, status: 200 | 201 = 200) {
  return isFailure(result) ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result, status)
}

/** Positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const id = c.req.param(name)
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}

/** A CSV download, `name` without the extension. The BOM makes Excel read it as UTF-8. */
export const csvResponse = (csv: string, name: string, headers: Record<string, string> = {}) => new Response('\uFEFF' + csv, { headers: {
  'Content-Type': 'text/csv; charset=utf-8',
  'Content-Disposition': `attachment; filename="${name}.csv"`,
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  ...headers,
} })

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
