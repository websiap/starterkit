import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseGroceryItemPatch } from '@/features/meals/contract'
import { idOf, invalid, noContent, route } from '@/features/meals/http'

export const PUT: Handler<Env> = route(async (c) => {
  const patch = parseGroceryItemPatch(await jsonInput(c))
  if (!patch || Object.keys(patch).length === 0) return invalid(c)
  return c.json(await database(c.env).mealsUpdateGroceryItem(c.get('user').id, idOf(c), patch))
})

export const DELETE: Handler<Env> = route(async (c) => {
  await database(c.env).mealsDeleteGroceryItems(c.get('user').id, [idOf(c)])
  return noContent(c)
})
