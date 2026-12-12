// Small helpers for Mizwala's admin routes: a numeric id from the path, and an RPC result as a response
// (null: not found; `{ error, status }`: refused; anything else: the JSON body).
import type { Context } from 'hono'
import type { Env } from '@/server/types'

export const idParam = (c: Context<Env>, name = 'id') => { const value = c.req.param(name) ?? ''; return /^\d{1,9}$/.test(value) ? Number(value) : null }

type Refusal = { error: string; status: 400 | 404 | 409 | 413 }
export function reply<T extends object>(c: Context<Env>, result: T | Refusal | null, notFound: string, status: 200 | 201 = 200) {
  if (!result) return c.json({ error: notFound }, 404)
  if ('error' in result && 'status' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, status)
}
