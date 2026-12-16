import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { notificationIds } from '../../../../contract-comm'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ ids }` or `{ all: true, through? }` (keep notifications newer than the displayed page unread). */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const ids = notificationIds(body)
  if (typeof ids === 'object' && 'error' in ids) return answer(c, ids)
  return answer(c, await database(c.env).ruangtimReadNotifications(userIdOf(c), ids))
}
