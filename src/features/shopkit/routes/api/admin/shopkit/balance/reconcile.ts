import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Cocokkan: read-only ledger reconciliation check. Changes nothing. */
export const POST: Handler<Env> = async (c) => {
  return c.json(await database(c.env).shopkitReconcileBalances())
}
