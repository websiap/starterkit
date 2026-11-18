import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../contract'
import { answer, invalid, userIdOf } from '../../../../http'

/** My chats: room chats and direct chats, newest first, with unread counts. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimConversations(userIdOf(c)))

/** `{ userId }`: opens (or starts) my direct chat with a colleague. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  const otherId = positiveId(body?.userId)
  if (!otherId) return invalid(c, 'Pilih rekan kerja.')
  return answer(c, await database(c.env).ruangtimOpenDirect(userIdOf(c), otherId))
}
