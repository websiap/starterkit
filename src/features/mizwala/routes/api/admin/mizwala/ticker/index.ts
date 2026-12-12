import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseTickerRow } from '@/features/mizwala/contract'

const INVALID = { error: 'Isi teks (1–300 karakter); label paling panjang 40 karakter.' }

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaTicker())

export const POST: Handler<Env> = async (c) => {
  const input = parseTickerRow(await jsonInput(c))
  if (!input) return c.json(INVALID, 400)
  return c.json(await database(c.env).mizwalaAddTicker(input), 201)
}
