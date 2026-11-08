import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseSettings } from '@/features/settings/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).getSettings())
export const PUT: Handler<Env> = async (c) => {
  const input = parseSettings(await jsonInput(c))
  return input ? c.json(await database(c.env).saveSettings(input)) : c.json({ error: 'Isi toleransi 0–240 menit dan pilih zona waktu.' }, 400)
}
