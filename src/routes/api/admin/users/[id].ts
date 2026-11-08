import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { idOf } from '@/features/meals/http'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'

const userId = (id: string) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null

export const PUT: Handler<Env> = async c => {
  const id = idOf(c)!
  if (userId(id) === null) return c.json({ error: 'ID tidak valid.' }, 400)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).updateUser(sessionToken(c), Number(id), input)
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}

export const DELETE: Handler<Env> = async c => {
  const id = userId(idOf(c)!)
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  const db = database(c.env)
  const keys = await db.fileKeysOf(id) // read first: the rows go away with the account
  const result = await db.deleteUser(sessionToken(c), id)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  // The account's rows are gone; remove what lives outside the MealHelperDb object: uploaded files and chat history.
  for (let i = 0; i < keys.length; i += 1000) await c.env.FILES.delete(keys.slice(i, i + 1000))
  await c.env.CHAT.getByName(`user-${id}`).erase()
  return c.json(result)
}
