import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/common/http'
import { jpegResponse } from '@/features/files/server'
import { database } from '@/server/db'

/** GET /api/attendance/:id/in or /out: the selfie. Only the employee it belongs to and admins may read it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const kind = c.req.param('kind')
  if (id === null || (kind !== 'in' && kind !== 'out')) return invalidId(c)
  const user = c.get('user')
  const key = await database(c.env).attendancePhotoKey({ id: user.id, admin: user.role === 'admin' }, id, kind)
  return (key && await jpegResponse(c.env.FILES, key)) || c.json({ error: 'Foto tidak ditemukan.' }, 404)
}
