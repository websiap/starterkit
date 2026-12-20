import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseFolderInput } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parseFolderInput(body)
  if (!input) return c.json({ error: 'Data folder tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaSaveFolder(c.get('user').id, input)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data, 201)
}
