import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseQris } from '@/features/gb/gobiz/contract'
import { database } from '@/server/db'

/** PUT {qris_payload}: the outlet's static QRIS payload, or empty to clear it. Invoices already created keep theirs. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseQris(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const db = database(c.env)
  await db.gbSaveGobizQris(input.qris_payload)
  return c.json(await db.gbGobizSetup())
}
