// Helpers for the ledger's API routes (Worker side).
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import type { Refusal } from './contract'

/** The `:id` parameter as a positive integer, or null. */
export function idParam(c: Context<Env>): number | null {
  const id = c.req.param('id')
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)

/** A refusal as its JSON body (`error`, `field`, `confirm`) with its status, or the result with `status`. */
export function reply<T extends object>(c: Context<Env>, result: T | Refusal, status: ContentfulStatusCode = 200) {
  if ('error' in result && 'status' in result) {
    const { error, field, confirm } = result as Refusal
    return c.json({ error, ...(field ? { field } : {}), ...(confirm ? { confirm } : {}) }, result.status as ContentfulStatusCode)
  }
  return c.json(result, status)
}
