import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { idParam, missing, outcome } from '@/features/posjaga/http'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return missing(c)
  const overnight = (await jsonInput(c))?.overnight
  return typeof overnight !== 'boolean' ? c.json({ error: 'Pilih menginap atau tidak.' }, 400) : outcome(c, await database(c.env).posjagaGuestOvernight(c.get('user').id, id, overnight))
}
