import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parsePantryItem } from '@/features/meals/contract'
import { invalid, route } from '@/features/meals/http'

export const GET: Handler<Env> = route(async (c) => c.json(await database(c.env).mealsListPantry(c.get('user').id)))

export const POST: Handler<Env> = route(async (c) => {
  const input = parsePantryItem(await jsonInput(c))
  if (!input) return invalid(c)
  const [item] = await database(c.env).mealsUpsertPantryItems(c.get('user').id, [input])
  return c.json(item, 201)
})
