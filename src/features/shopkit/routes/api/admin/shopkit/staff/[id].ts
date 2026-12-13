import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { parseAccess } from '@/features/shopkit/permissions'
import { database } from '@/server/db'

/** Sets one staff account's access: `{ full, permissions }`. It applies from that account's next request. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const access = parseAccess(await jsonInput(c))
  if (!access) return invalidRequest(c)
  const result = id === null ? null : await database(c.env).shopkitSaveStaffAccess(c.get('user').id, id, access)
  if (!result) return notFound(c, 'Staf')
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
