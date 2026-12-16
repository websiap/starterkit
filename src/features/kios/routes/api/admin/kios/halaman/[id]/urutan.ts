import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { MESSAGES } from '@/features/kios/contract'
import { answer, idOf, invalidId, pageMissing } from '@/features/kios/http'

/** Puts the page's blocks in order: `{ ids: [...] }`, every block of the page once. */
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const ids = (await jsonInput(c))?.ids
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((x) => idOf(x) !== null)) return c.json({ error: MESSAGES.order }, 422)
  return answer(c, await database(c.env).kiosReorderBlocks(id, ids as number[]), pageMissing)
}
