import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseGroceryItems } from '@/features/meals/contract'
import { idOf, invalid, route } from '@/features/meals/http'

export const POST: Handler<Env> = route(async (c) => {
  const items = parseGroceryItems(await jsonInput(c))
  if (!items) return invalid(c)
  return c.json(await database(c.env).mealsAddGroceryItems(c.get('user').id, idOf(c), items), 201)
})
