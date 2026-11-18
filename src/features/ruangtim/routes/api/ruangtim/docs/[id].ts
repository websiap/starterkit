import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { docChange } from '../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Dokumen tidak ditemukan.' }

export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimDoc(userIdOf(c), id))
}

/** `{ title?, body?, folderId?, secret?, archived? }`; a new title or body keeps the previous one as a version. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = docChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeDoc(userIdOf(c), id, change))
}
