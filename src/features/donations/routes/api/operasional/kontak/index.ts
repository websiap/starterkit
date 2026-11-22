import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { contactInput } from '@/features/donations/contract'

// The contact list (the "Kontak & grup" screen). `grup` is `all` or a group id; `status` facets the holds.
const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const GET: Handler<Env> = async (c) => {
  const groupParam = c.req.query('grup') ?? 'all'
  const group = groupParam === 'all' ? 'all' : idOf(groupParam)
  if (group === null) return c.json({ error: 'Grup tidak ditemukan.' }, 404)
  const statusRaw = c.req.query('status') ?? 'all'
  const status = (['all', 'on', 'off'] as readonly string[]).includes(statusRaw) ? statusRaw as 'all' | 'on' | 'off' : 'all'
  const result = await database(c.env).donationsContacts(c.get('user').id, { group, q: c.req.query('q') ?? '', status })
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

export const POST: Handler<Env> = async (c) => {
  const input = contactInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Input kontak tidak valid.' }, 400)
  const result = await database(c.env).donationsContactCreate(c.get('user').id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
