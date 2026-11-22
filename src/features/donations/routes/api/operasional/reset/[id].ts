import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

/** The administrator sets the temporary password; it comes back once, to hand over through the confirmed channel. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = await jsonInput(c)
  if (!id || !input || typeof input.password !== 'string') return c.json({ error: 'Isi kata sandi sementara.' }, 400)
  const result = await database(c.env).donationsCompleteReset(c.get('user').id, id, input.password)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

/** Cancels an open request: the CS who asked for it, or an administrator. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsCancelReset(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
