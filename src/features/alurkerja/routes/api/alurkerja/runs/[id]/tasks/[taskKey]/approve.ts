import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseApprovalDecisionInput, parsePositiveId } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  const taskKey = c.req.param('taskKey')
  if (!id || !taskKey) return c.json({ error: 'Permintaan persetujuan tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const input = parseApprovalDecisionInput(body)
  if (!input) return c.json({ error: 'Keputusan persetujuan tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaDecideApproval(c.get('user').id, id, taskKey, input)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
