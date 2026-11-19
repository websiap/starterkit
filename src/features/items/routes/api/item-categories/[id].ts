import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseName } from '@/features/items/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseName(await jsonInput(c), 'kategori')
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).itemsUpdateCategory(id, input.name, input.active))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).itemsDeleteCategory(id))
}
