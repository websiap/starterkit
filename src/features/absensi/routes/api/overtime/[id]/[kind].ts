import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/common/http'
import { jpegResponse } from '@/features/files/server'
import { OVERTIME_PHOTO_KINDS, type OvertimePhotoKind } from '@/features/overtime/contract'
import { database } from '@/server/db'

/** GET /api/overtime/:id/start or /end: a stored selfie. Only the employee it belongs to and admins may read it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const kind = c.req.param('kind') as OvertimePhotoKind
  if (id === null || !OVERTIME_PHOTO_KINDS.includes(kind)) return invalidId(c)
  const user = c.get('user')
  const key = await database(c.env).absensiOvertimePhotoKey({ id: user.id, admin: user.role === 'admin' }, id, kind)
  return (key && await jpegResponse(c.env.FILES, key)) || c.json({ error: 'Foto tidak ditemukan.' }, 404)
}
