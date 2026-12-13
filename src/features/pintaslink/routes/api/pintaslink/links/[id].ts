import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseLinkPatch } from '@/features/pintaslink/contract'
import { linkId } from '@/features/pintaslink/http'
import { database } from '@/server/db'

const missing = (c: Context<Env>) => c.json({ error: 'Link tidak ditemukan.' }, 404)

export const GET: Handler<Env> = async c => {
  const id = linkId(c)
  const link = id === null ? null : await database(c.env).pintaslinkGet(id)
  return link ? c.json(link) : missing(c)
}

export const PATCH: Handler<Env> = async c => {
  const id = linkId(c)
  if (id === null) return missing(c)
  const patch = parseLinkPatch(await jsonInput(c))
  if (!patch.ok) return c.json({ error: patch.error }, 400)
  const result = await database(c.env).pintaslinkUpdate(id, patch.value, new URL(c.req.url).host)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result.link)
}

export const DELETE: Handler<Env> = async c => {
  const id = linkId(c)
  return id !== null && await database(c.env).pintaslinkDelete(id) ? c.json({ deleted: true }) : missing(c)
}
