import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// DELETE /api/installations/:id: removes the record from the member's list. The app keeps running in their account.
export const DELETE: Handler<Env> = async c => {
  const id = c.req.param('id') ?? ''
  if (!/^[1-9]\d{0,15}$/.test(id)) return c.json({ error: 'ID tidak valid.' }, 400)
  return await database(c.env).installerForgetInstallation(c.get('user').id, Number(id))
    ? c.json({ deleted: true })
    : c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
}
