import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseStandaloneTaskInput } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parseStandaloneTaskInput(body)
  if (!input || !input.title) return c.json({ error: 'Judul tugas wajib diisi.' }, 400)
  const res = await database(c.env).alurkerjaSaveStandaloneTask(c.get('user').id, input)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data, 201)
}
