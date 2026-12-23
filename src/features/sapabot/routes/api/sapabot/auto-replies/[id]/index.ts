import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { NOT_FOUND_MESSAGE, parseAutoReply, parseId } from '@/features/sapabot/auto/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = parseId(c.req.param('id'))
  if (id === null) return c.json({ error: NOT_FOUND_MESSAGE }, 404)
  const parsed = parseAutoReply(await c.req.json().catch(() => null))
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).sapabotSaveAutoReply(id, parsed.input, c.get('user')?.id ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

/** Switches the entry on or off. */
export const PATCH: Handler<Env> = async (c) => {
  const id = parseId(c.req.param('id'))
  if (id === null) return c.json({ error: NOT_FOUND_MESSAGE }, 404)
  const body = await c.req.json<{ enabled?: unknown } | null>().catch(() => null)
  if (typeof body?.enabled !== 'boolean') return c.json({ error: 'Status aktif wajib diisi.' }, 400)
  const result = await database(c.env).sapabotSetAutoReplyEnabled(id, body.enabled, c.get('user')?.id ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parseId(c.req.param('id'))
  if (id === null) return c.json({ error: NOT_FOUND_MESSAGE }, 404)
  const result = await database(c.env).sapabotDeleteAutoReply(id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
