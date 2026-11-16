import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { parseDecision } from '@/features/leave/contract'
import { database } from '@/server/db'

/** PUT /api/admin/leave/:id with `{ status: 'approved' | 'rejected' }`. Only a pending request can be decided. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const status = parseDecision(await jsonInput(c))
  return status ? respond(c, await database(c.env).absensiDecideLeave(c.get('user').id, id, status)) : c.json({ error: 'Pilih setujui atau tolak.' }, 400)
}
