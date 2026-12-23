import type { Handler } from 'hono'
import { isError } from '@/features/bukuwarga/contract'
import { PHOTO_UPLOAD, withPhoto } from '@/features/bukuwarga/file-store'
import { reply, route } from '@/features/bukuwarga/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const upload = PHOTO_UPLOAD

export const GET = route(({ db, user }) => db.bukuwargaSignatureGet(user))

/** multipart: `photo`. The signature on letters approved from now on. */
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData().catch(() => null)
  const result = await withPhoto<{ photo: number; old: string | null }>(c, form?.get('photo'), file => database(c.env).bukuwargaSignatureSet(c.get('user')!.id, file))
  if (isError(result)) return reply(c, result)
  if (result.old) c.executionCtx.waitUntil(c.env.PRIVATE_FILES.delete(result.old))
  return c.json({ photo: result.photo }, 201)
}
