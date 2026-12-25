import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/common/http'
import { jpegResponse } from '@/features/files/server'
import { database } from '@/server/db'

/** GET /api/requests/:id/photo: the selfie of a punch that waits for an admin or was rejected. Only its employee and admins may read it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const user = c.get('user')
  const key = await database(c.env).absensiRequestPhotoKey({ id: user.id, admin: user.role === 'admin' }, id)
  return (key && await jpegResponse(c.env.FILES, key)) || c.json({ error: 'Foto tidak ditemukan.' }, 404)
}
