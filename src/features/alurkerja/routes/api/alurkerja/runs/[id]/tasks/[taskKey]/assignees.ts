import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId, parsePrincipalList } from '@/features/alurkerja/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  const taskKey = c.req.param('taskKey')
  if (!id || !taskKey) return c.json({ error: 'Permintaan tugas tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null) as { assignees?: unknown } | null
  const assignees = parsePrincipalList(body?.assignees)
  if (!assignees) return c.json({ error: 'Daftar penanggung jawab tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaReassignTask(c.get('user').id, id, taskKey, assignees)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
