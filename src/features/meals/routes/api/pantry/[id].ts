import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parsePantryPatch } from '@/features/meals/contract'
import { idOf, invalid, noContent, route } from '@/features/meals/http'

export const PUT: Handler<Env> = route(async (c) => {
  const patch = parsePantryPatch(await jsonInput(c))
  if (!patch) return invalid(c)
  return c.json(await database(c.env).mealsUpdatePantryItem(c.get('user').id, idOf(c), patch))
})

export const DELETE: Handler<Env> = route(async (c) => {
  await database(c.env).mealsDeletePantryItems(c.get('user').id, [idOf(c)])
  return noContent(c)
})
