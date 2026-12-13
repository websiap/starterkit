import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseFlowInput } from '@/features/flowkit/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const rawFolder = c.req.query('folderId')
  let folderId: number | null | undefined = undefined
  if (rawFolder === 'none') folderId = null
  else if (rawFolder) {
    const n = Number(rawFolder)
    if (Number.isSafeInteger(n) && n > 0) folderId = n
  }
  const flows = await database(c.env).flowkitListFlows(user.id, folderId)
  return c.json({ flows })
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const input = parseFlowInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data alur tidak valid.' }, 400)
  const result = await database(c.env).flowkitCreateFlow(user.id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ flow: result.flow }, 201)
}
