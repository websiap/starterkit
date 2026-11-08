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

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
