import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const POST: Handler<Env> = async c => {
  let linkId: string | null = null
  try { const b = await c.req.json(); if (typeof b?.linkId === 'string' && b.linkId.length <= 40) linkId = b.linkId } catch {}
  await database(c.env).infaqlinkGateView(linkId)
  return c.body(null, 204)
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
