import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/**
 * Counts a visit to a business's card, after the answer is sent: a slow or failing count never holds up the customer.
 * A HEAD request (Hono answers it with the GET route) is a check, not a visit.
 */
export function countScan(c: Context<Env>, businessId: string) {
  if (c.req.method !== 'GET') return
  c.executionCtx.waitUntil(database(c.env).ulaslinkRecordScan(businessId).catch((error: unknown) => console.error(error)))
}
