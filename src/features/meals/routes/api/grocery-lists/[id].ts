import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseName } from '@/features/meals/contract'
import { idOf, invalid, noContent, route } from '@/features/meals/http'

export const GET: Handler<Env> = route(async (c) => c.json(await database(c.env).mealsGetGroceryList(c.get('user').id, idOf(c))))

export const PUT: Handler<Env> = route(async (c) => {
  const input = parseName(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).mealsRenameGroceryList(c.get('user').id, idOf(c), input.name))
})

export const DELETE: Handler<Env> = route(async (c) => {
  await database(c.env).mealsDeleteGroceryList(c.get('user').id, idOf(c))
  return noContent(c)
})
