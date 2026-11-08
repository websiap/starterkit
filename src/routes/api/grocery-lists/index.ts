import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseName } from '@/features/meals/contract'
import { invalid } from '@/features/meals/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listGroceryLists(c.get('user').id))

export const POST: Handler<Env> = async (c) => {
  const input = parseName(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).createGroceryList(c.get('user').id, input.name), 201)
}
