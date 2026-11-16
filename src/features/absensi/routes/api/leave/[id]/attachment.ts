import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/common/http'
import { jpegResponse } from '@/features/files/server'
import { database } from '@/server/db'

/** GET /api/leave/:id/attachment: only the employee who filed the request and admins may read it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const user = c.get('user')
  const key = await database(c.env).absensiLeaveAttachmentKey({ id: user.id, admin: user.role === 'admin' }, id)
  return (key && await jpegResponse(c.env.FILES, key)) || c.json({ error: 'Lampiran tidak ditemukan.' }, 404)
}
