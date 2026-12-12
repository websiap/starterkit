import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseDailyOfficers } from '@/features/mizwala/contract'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaOfficers())

export const PUT: Handler<Env> = async (c) => {
  const rows = parseDailyOfficers(await jsonInput(c))
  if (!rows) return c.json({ error: 'Data petugas tidak valid (nama paling panjang 60 karakter).' }, 400)
  return c.json(await database(c.env).mizwalaSaveDailyOfficers(rows))
}
