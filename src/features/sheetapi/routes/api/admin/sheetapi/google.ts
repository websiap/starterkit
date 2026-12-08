import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseCredentials } from '@/features/sheetapi/contract'
import { GoogleClient } from '@/features/sheetapi/google-auth'
import { googleFailure } from '@/features/sheetapi/management'

export const GET: Handler<Env> = async c => c.json(await database(c.env).sheetapiGoogleStatus())

export const PUT: Handler<Env> = async c => {
  const input = await jsonInput(c) as { credentials?: unknown } | null
  const credentials = parseCredentials(input?.credentials)
  if (!credentials) return c.json({ error: 'Masukkan JSON Service Account yang valid.' }, 400)
  const connection = { credentials, revision: crypto.randomUUID() }
  try {
    await new GoogleClient(connection).getToken()
  } catch (error) {
    return googleFailure(c, error)
  }
  const result = await database(c.env).sheetapiSaveGoogle(connection, c.get('user').id)
  return result ? c.json(result) : c.json({ error: 'SETTINGS_KEY belum dikonfigurasi di server. Kredensial belum disimpan.' }, 503)
}
