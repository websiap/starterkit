import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { fileName } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'
import { serveFile } from '../../../../uploads'

const missing = { error: 'Berkas tidak ditemukan.' }

/** The file, for someone who may see its card (images and PDFs inline; `?unduh=1` downloads). */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return serveFile(c, id)
}

/** `{ name }`: renames the attachment (the R2 key stays). */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  const name = fileName(body?.name)
  if (!name) return invalid(c, 'Nama berkas tidak valid.')
  return answer(c, await database(c.env).ruangtimChangeFile(userIdOf(c), id, name))
}

/** Removes the attachment at once; the object is purged later. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimChangeFile(userIdOf(c), id, null))
}
