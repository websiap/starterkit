import type { Handler } from 'hono'
import { clientKey } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { appRouter } from '../../../../../router'
import { serve } from '../../../../../trpc'

// /api/trpc/<a.b>,<c.d>: a batch names its procedures in one path segment.
const handler: Handler<Env> = c => serve(appRouter, c.req.raw, async () => {
  const key = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  const found = key ? await database(c.env).keepitKeyUser(key) : null
  // Not worth failing the request for: during a backup, say, the next one tries again.
  if (found?.stale) await database(c.env).keepitTouchKey(found.apiKeyId).catch(() => null)
  return { env: c.env, origin: new URL(c.req.url).origin, clientKey: clientKey(c), user: found?.user ?? null, apiKeyId: found?.apiKeyId ?? null }
})
export const GET = handler
export const POST = handler
