import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRecipePatch } from '@/features/meals/contract'
import { invalid, noContent, idOf } from '@/features/meals/http'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const userId = c.get('user').id
  const id = idOf(c)
  const [recipe, links] = await Promise.all([db.getRecipe(userId, id), db.getRecipeLinks(userId, id)])
  return c.json({ recipe, links })
}

export const PUT: Handler<Env> = async (c) => {
  const patch = parseRecipePatch(await jsonInput(c))
  if (!patch) return invalid(c)
  return c.json(await database(c.env).updateRecipe(c.get('user').id, idOf(c), patch))
}

export const DELETE: Handler<Env> = async (c) => {
  await database(c.env).deleteRecipe(c.get('user').id, idOf(c))
  return noContent(c)
}
