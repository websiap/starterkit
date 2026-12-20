import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID halaman tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null) as { versionNo?: unknown } | null
  const versionNo = typeof body?.versionNo === 'number' && Number.isInteger(body.versionNo) && body.versionNo > 0 ? body.versionNo : null
  if (!versionNo) return c.json({ error: 'Nomor versi revisi tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaRestorePageRevision(c.get('user').id, id, versionNo)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
