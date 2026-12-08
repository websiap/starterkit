import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseTokenInput } from '@/features/sheetapi/contract'

export const GET: Handler<Env> = async c => c.json(await database(c.env).sheetapiListTokens(new URL(c.req.url).search))

export const POST: Handler<Env> = async c => {
  const input = parseTokenInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Nama atau akun Google untuk token tidak valid.' }, 400)
  const result = await database(c.env).sheetapiCreateToken(input)
  return result ? c.json(result, 201) : c.json({ error: 'Akun Google tidak ditemukan.' }, 404)
}
