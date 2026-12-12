import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRamadhanNames } from '@/features/mizwala/contract'
import { reply } from '@/features/mizwala/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaRamadhan())

/** `{ nights: [{ night, imam, bilal, kultum, takjil }] }`: the names of nights already made. */
export const PUT: Handler<Env> = async (c) => {
  const rows = parseRamadhanNames(await jsonInput(c))
  if (typeof rows === 'string') return c.json({ error: rows }, 400)
  return reply(c, await database(c.env).mizwalaSaveRamadhan(rows), 'Malam tidak ditemukan.')
}

export const DELETE: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaClearRamadhan())
