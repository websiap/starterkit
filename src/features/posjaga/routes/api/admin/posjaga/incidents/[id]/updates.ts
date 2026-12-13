import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checkUpdate } from '@/features/posjaga/contract'
import { idParam, missing, outcome } from '@/features/posjaga/http'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return missing(c)
  const update = checkUpdate({ ...await jsonInput(c), id: crypto.randomUUID(), changed_at: Math.floor(Date.now() / 1000) })
  return typeof update === 'string' ? c.json({ error: update }, 400) : outcome(c, await database(c.env).posjagaIncidentUpdate(c.get('user').id, id, update))
}
