import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseBoard } from '@/features/feedback/contract'
import { bad, invalid, positiveId, productMissing } from '@/features/feedback/http'

/** `{ productId, name, description, isPublic, acceptsPosts }`: a new board at the end of the product's list. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseBoard(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const board = await database(c.env).feedbackCreateBoard(productId, parsed.input)
  return board ? c.json(board, 201) : productMissing(c)
}

/** `{ productId, ids }`: the product's boards in their new order (every board exactly once). */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  const ids = Array.isArray(body?.ids) ? body.ids.map(positiveId) : null
  if (productId === null || !ids || ids.includes(null)) return bad(c, 'Permintaan tidak valid.')
  const boards = await database(c.env).feedbackOrderBoards(productId, ids as number[])
  return boards ? c.json(boards) : bad(c, 'Urutan papan tidak cocok dengan papan produk ini. Muat ulang halaman.')
}
