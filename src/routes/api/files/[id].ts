import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseFileLink } from '@/features/meals/contract'
import { invalid, noContent, idOf } from '@/features/meals/http'

export const PUT: Handler<Env> = async (c) => {
  const input = parseFileLink(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).linkFile(c.get('user').id, idOf(c), input.recipeId))
}

export const DELETE: Handler<Env> = async (c) => {
  const storageKey = await database(c.env).deleteFileRow(c.get('user').id, idOf(c))
  await c.env.FILES.delete(storageKey)
  return noContent(c)
}
