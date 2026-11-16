import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseName } from '@/features/meals/contract'
import { invalid, route } from '@/features/meals/http'

export const GET: Handler<Env> = route(async (c) => c.json(await database(c.env).mealsListGroceryLists(c.get('user').id)))

export const POST: Handler<Env> = route(async (c) => {
  const input = parseName(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).mealsCreateGroceryList(c.get('user').id, input.name), 201)
})
