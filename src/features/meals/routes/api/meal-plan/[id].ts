import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseMealEntryPatch } from '@/features/meals/contract'
import { idOf, invalid, noContent, route } from '@/features/meals/http'

export const PUT: Handler<Env> = route(async (c) => {
  const patch = parseMealEntryPatch(await jsonInput(c))
  if (!patch) return invalid(c)
  return c.json(await database(c.env).mealsUpdateMealPlanEntry(c.get('user').id, idOf(c), patch))
})

export const DELETE: Handler<Env> = route(async (c) => {
  await database(c.env).mealsDeleteMealPlanEntries(c.get('user').id, [idOf(c)])
  return noContent(c)
})
