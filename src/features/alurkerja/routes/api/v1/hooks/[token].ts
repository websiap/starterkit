import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { hashToken } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** An incoming trigger: the token in the path is the credential. An empty body starts a run without values. */
export const POST: Handler<Env> = async (c) => {
  const empty = c.req.header('Content-Length') === '0' || !c.req.raw.body
  const body = empty ? {} : await jsonInput(c)
  if (!body) return c.json({ error: 'Kirim data JSON berupa objek.' }, 400)
  const result = await database(c.env).alurkerjaRunHook(await hashToken(c.req.param('token') ?? ''), body)
  return result.ok ? c.json(result.data, 201) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
