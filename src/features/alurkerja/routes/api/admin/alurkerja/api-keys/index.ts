import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { parseApiKeyInput } from '@/features/alurkerja/contract-automation'
import { hashToken, newToken } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).alurkerjaListApiKeys())

/** Makes a key. The key itself is in this answer only: the database keeps a hash. */
export const POST: Handler<Env> = async (c) => {
  const input = parseApiKeyInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama kunci API (maksimal 80 karakter).' }, 400)
  const token = `ak_${newToken()}`
  const key = await database(c.env).alurkerjaCreateApiKey(c.get('user').id, input, { hash: await hashToken(token), prefix: token.slice(0, 9) })
  return c.json({ key, token }, 201)
}
