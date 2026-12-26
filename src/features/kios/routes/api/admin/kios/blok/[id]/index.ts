import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, blockMissing, idOf, invalidId } from '@/features/kios/http'
import { blockInput } from '@/features/kios/block-input'

/** Changes a block's data and show window: `{ type, data, showFrom, showUntil }` (the type cannot change). */
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  // A text block's stored HTML, so that a change of its colour leaves the text alone.
  const input = await blockInput(body, body?.type === 'text' ? await database(c.env).kiosBlockHtml(id) : null)
  if (!input.ok) return c.json({ error: input.error }, 422)
  return answer(c, await database(c.env).kiosUpdateBlock(id, input.value), blockMissing)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  return answer(c, await database(c.env).kiosDeleteBlock(id), blockMissing)
}
