import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseFileLink } from '@/features/meals/contract'
import { idOf, invalid, noContent, route } from '@/features/meals/http'

export const PUT: Handler<Env> = route(async (c) => {
  const input = parseFileLink(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).mealsLinkFile(c.get('user').id, idOf(c), input.recipeId))
})

export const DELETE: Handler<Env> = route(async (c) => {
  const storageKey = await database(c.env).mealsDeleteFileRow(c.get('user').id, idOf(c))
  await c.env.FILES.delete(storageKey)
  return noContent(c)
})
