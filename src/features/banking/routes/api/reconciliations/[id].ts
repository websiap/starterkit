import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId } from '@/features/ledger/http'

/** A reconciliation with its items and what each posts to the account now. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const found = await database(c.env).bankingReconciliation(id)
  return found ? c.json(found) : c.json({ error: 'Rekonsiliasi tidak ditemukan.' }, 404)
}
