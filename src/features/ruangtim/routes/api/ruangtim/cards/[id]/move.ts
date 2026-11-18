import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../../contract'
import { cardMove } from '../../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

const missing = { error: 'Tugas tidak ditemukan.' }

/** `?listId=`: what a move to another room keeps and drops. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  const listId = positiveId(c.req.query('listId'))
  if (!id) return c.json(missing, 404)
  if (!listId) return invalid(c, 'List tujuan tidak valid.')
  return answer(c, await database(c.env).ruangtimPreviewMove(userIdOf(c), id, listId))
}

/** `{ listId, index }` (`index`: a number, `'top'`, or `'bottom'`). Answers where the card was, for "Urungkan". */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const move = cardMove(body)
  if ('error' in move) return answer(c, move)
  return answer(c, await database(c.env).ruangtimMoveCard(userIdOf(c), id, move))
}
