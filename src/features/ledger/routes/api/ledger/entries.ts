import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?type=journal&id=12`: the entries that source posted (the "Jurnal" tab of a drawer). */
export const GET: Handler<Env> = async (c) => {
  const type = c.req.query('type') ?? ''
  const id = Number(c.req.query('id'))
  if (!/^[a-z_]{1,30}$/.test(type) || !Number.isSafeInteger(id) || id < 1) return c.json({ error: 'Sumber tidak valid.' }, 400)
  return c.json({ items: await database(c.env).ledgerSourceEntries(type, id) })
}
