import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { KEY_NAME_MAX, parseKeyName } from '@/features/keepit/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json(await database(c.env).keepitListKeys(c.get('user').id))

export const POST: Handler<Env> = async c => {
  let name: string
  try {
    name = parseKeyName((await jsonInput(c))?.name)
  } catch {
    return c.json({ error: `Isi nama kunci (maks. ${KEY_NAME_MAX} karakter).` }, 400)
  }
  return c.json(await database(c.env).keepitCreateApiKey(c.get('user').id, name), 201)
}
