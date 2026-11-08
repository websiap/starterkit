import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRecipe } from '@/features/meals/contract'
import { invalid } from '@/features/meals/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listRecipes(c.get('user').id, c.req.query('q')))

export const POST: Handler<Env> = async (c) => {
  const input = parseRecipe(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).createRecipe(c.get('user').id, input), 201)
}
