import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseBoard } from '@/features/feedback/contract'
import { bad, boardMissing, idParam, invalid, invalidId, positiveId } from '@/features/feedback/http'

/** `{ productId, name, description, isPublic, acceptsPosts }`. The slug stays, so portal links keep working. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseBoard(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const board = await database(c.env).feedbackUpdateBoard(productId, id, parsed.input)
  return board ? c.json(board) : boardMissing(c)
}

/** `?productId=`. A board that still has posts is refused (409): move them to another board first. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackDeleteBoard(productId, id)
  if (result === 'missing') return boardMissing(c)
  if (result === 'has-posts') return c.json({ error: 'Papan ini masih berisi masukan. Pindahkan masukannya ke papan lain dulu.' }, 409)
  return c.json({ deleted: true })
}
