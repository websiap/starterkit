import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsStaffDonation(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ donation: result })
}

/** `{ action: confirm | reverse, reference?, reason? }` — the one settlement path; a reversal needs its reason. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = await jsonInput(c)
  if (!id || !input || (input.action !== 'confirm' && input.action !== 'reverse')) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsSettle(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ donation: result })
}
