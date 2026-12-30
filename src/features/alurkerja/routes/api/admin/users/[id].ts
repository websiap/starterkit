import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { DELETE as deleteAccount } from '@/features/auth/routes/api/admin/users/[id]'

// The starter's route (`replace` in src/project/config.ts). It refuses such an account too, but cannot say what holds it.
export { PUT } from '@/features/auth/routes/api/admin/users/[id]'

export const DELETE: Handler<Env> = async (c, next) => {
  const id = parsePositiveId(c.req.param('id'))
  if (id && id !== c.get('user').id) {
    const reason = await database(c.env).alurkerjaAccountKeptReason(id)
    if (reason) return c.json({ error: reason }, 409)
  }
  return deleteAccount(c, next)
}
