import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseName } from '@/features/items/contract'

export const GET: Handler<Env> = async (c) => c.json({ items: await database(c.env).itemsUnits() })

/** `{ name }`: a new satuan. */
export const POST: Handler<Env> = async (c) => {
  const input = parseName(await jsonInput(c), 'satuan')
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).itemsCreateUnit(input.name), 201)
}
