import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRecipeToList } from '@/features/meals/contract'
import { invalid, idOf } from '@/features/meals/http'

export const POST: Handler<Env> = async (c) => {
  const input = parseRecipeToList(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).addRecipeToGroceryList(c.get('user').id, idOf(c), input.recipeId, input.servings), 201)
}
