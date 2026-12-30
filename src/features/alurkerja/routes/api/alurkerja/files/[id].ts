import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { handleFileDelete, handleFileDownload } from '@/features/alurkerja/uploads'

export const GET: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID file tidak valid.' }, 400)
  return handleFileDownload(c, id)
}

/** `?runId=&widgetKey=`: the field to empty; without them, the field the file was uploaded to. `deleted`: whether the file itself is gone. */
export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID file tidak valid.' }, 400)
  const { runId: run, widgetKey } = c.req.query()
  if (run === undefined && widgetKey === undefined) return handleFileDelete(c, id)
  const runId = parsePositiveId(run)
  if (!runId || !widgetKey) return c.json({ error: 'Tempat file tidak valid.' }, 400)
  return handleFileDelete(c, id, { runId, widgetKey })
}
