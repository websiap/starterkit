import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { handleFileDelete, handleFileDownload } from '@/features/alurkerja/uploads'

export const GET: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID file tidak valid.' }, 400)
  return handleFileDownload(c, id)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID file tidak valid.' }, 400)
  return handleFileDelete(c, id)
}
