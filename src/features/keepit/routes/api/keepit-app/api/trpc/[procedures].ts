import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { appRouter } from '../../../../../router'
import { serve } from '../../../../../trpc'

// /api/trpc/<a.b>,<c.d>: a batch names its procedures in one path segment.
const handler: Handler<Env> = c => serve(appRouter, c.req.raw, async () => {
  const key = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  const found = key ? await database(c.env).keepitKeyUser(key) : null
  return { env: c.env, origin: new URL(c.req.url).origin, user: found?.user ?? null, apiKeyId: found?.apiKeyId ?? null }
})
export const GET = handler
export const POST = handler
