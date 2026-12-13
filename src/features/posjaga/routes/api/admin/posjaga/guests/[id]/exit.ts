import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checkExit } from '@/features/posjaga/contract'
import { idParam, missing, outcome } from '@/features/posjaga/http'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return missing(c)
  const exit = checkExit({ ...await jsonInput(c), id: crypto.randomUUID(), visit_id: id })
  return typeof exit === 'string' ? c.json({ error: exit }, 400) : outcome(c, await database(c.env).posjagaGuestExit(c.get('user').id, exit))
}
