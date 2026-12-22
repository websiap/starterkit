import type { Handler } from 'hono'
import { clientKey } from '@/features/auth/http'
import type { Env } from '@/server/types'
import { appCaller } from '../../../../../http'
import { appRouter } from '../../../../../router'
import { serve } from '../../../../../trpc'

// /api/trpc/<a.b>,<c.d>: a batch names its procedures in one path segment.
const handler: Handler<Env> = c => serve(appRouter, c.req.raw, async () => {
  const found = await appCaller(c)
  return { env: c.env, origin: new URL(c.req.url).origin, clientKey: clientKey(c), user: found?.user ?? null, apiKeyId: found?.apiKeyId ?? null }
})
export const GET = handler
export const POST = handler
