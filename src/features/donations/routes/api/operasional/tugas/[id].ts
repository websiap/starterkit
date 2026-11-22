import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsTask(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

/** `{ result: 'sent' | 'skipped', message?, reason? }` — the explicit mark. Opening the wa.me link is not
 *  sending; only this is, and eligibility is rechecked here. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsTaskMark(c.get('user').id, id, await jsonInput(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ task: result })
}
