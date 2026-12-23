import type { Handler } from 'hono'
import { isError } from '@/features/bukuwarga/contract'
import { reply } from '@/features/bukuwarga/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Letters approved from now on carry no signature image. */
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).bukuwargaSignatureRemove(c.get('user')!.id)
  if (isError(result)) return reply(c, result)
  if (result.old) c.executionCtx.waitUntil(c.env.PRIVATE_FILES.delete(result.old))
  return c.json({ removed: true })
}
