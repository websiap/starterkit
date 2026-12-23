import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { isIsoDate } from '@/features/alurkerja/contract-automation'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** `{ date: 'YYYY-MM-DD' }` puts the task off until that morning; `{ date: null }` ends that. */
export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  const taskKey = c.req.param('taskKey')
  const date = (await jsonInput(c))?.date
  if (!id || !taskKey || (date !== null && !isIsoDate(date))) return c.json({ error: 'Tanggal penundaan tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaSnoozeTask(c.get('user').id, id, taskKey, date)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
