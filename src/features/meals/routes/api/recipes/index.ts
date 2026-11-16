import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRecipe } from '@/features/meals/contract'
import { invalid, route } from '@/features/meals/http'

export const GET: Handler<Env> = route(async (c) => c.json(await database(c.env).mealsListRecipes(c.get('user').id, c.req.query('q'))))

export const POST: Handler<Env> = route(async (c) => {
  const input = parseRecipe(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).mealsCreateRecipe(c.get('user').id, input), 201)
})
