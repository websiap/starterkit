import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId } from '../../../../contract'
import { answer, userIdOf } from '../../../../http'

/** My notifications, newest first; `?unread=1` only unread; `?before=<id>` pages back. */
export const GET: Handler<Env> = async c => {
  const before = c.req.query('before') ? positiveId(c.req.query('before')) : null
  return answer(c, await database(c.env).ruangtimNotifications(userIdOf(c), c.req.query('unread') === '1', before))
}
