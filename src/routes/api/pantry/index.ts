import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parsePantryItem } from '@/features/meals/contract'
import { invalid } from '@/features/meals/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listPantry(c.get('user').id))

export const POST: Handler<Env> = async (c) => {
  const input = parsePantryItem(await jsonInput(c))
  if (!input) return invalid(c)
  const [item] = await database(c.env).upsertPantryItems(c.get('user').id, [input])
  return c.json(item, 201)
}
