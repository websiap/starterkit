import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { resetRequestInput } from '@/features/donations/contract'

// Password resets (DESIGN §2): CS and administrators see and record the requests; completing one is the admin's.
export const GET: Handler<Env> = async (c) => {
  const resets = await database(c.env).donationsListResets(c.get('user').id)
  if ('error' in resets) return c.json({ error: resets.error }, resets.status)
  return c.json({ resets })
}

/** `{ userId, note }`: how the identity was confirmed (a call or message to the number on file). */
export const POST: Handler<Env> = async (c) => {
  const input = resetRequestInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi anggota dan cara identitasnya dikonfirmasi.' }, 400)
  const result = await database(c.env).donationsRequestReset(c.get('user').id, input.userId, input.note)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
