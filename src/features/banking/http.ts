// Request helpers of the banking routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'

/** `?account=<id>` as a positive integer, or null. */
export function accountParam(c: Context<Env>): number | null {
  const value = Number(c.req.query('account'))
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
