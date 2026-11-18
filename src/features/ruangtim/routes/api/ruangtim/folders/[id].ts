import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { folderChange } from '../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

/** `{ name?, parentId?, archived? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Folder tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = folderChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeFolder(userIdOf(c), id, change))
}
