import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseName } from '@/features/meals/contract'
import { invalid, noContent, idOf } from '@/features/meals/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).getGroceryList(c.get('user').id, idOf(c)))

export const PUT: Handler<Env> = async (c) => {
  const input = parseName(await jsonInput(c))
  if (!input) return invalid(c)
  return c.json(await database(c.env).renameGroceryList(c.get('user').id, idOf(c), input.name))
}

export const DELETE: Handler<Env> = async (c) => {
  await database(c.env).deleteGroceryList(c.get('user').id, idOf(c))
  return noContent(c)
}
