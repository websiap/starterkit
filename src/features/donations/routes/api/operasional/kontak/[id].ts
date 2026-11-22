import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { contactInput } from '@/features/donations/contract'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsContact(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = contactInput(await jsonInput(c))
  if (!id || !input) return c.json({ error: 'Input kontak tidak valid.' }, 400)
  const result = await database(c.env).donationsContactUpdate(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ contact: result })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsContactDelete(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
