import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isHitKind } from '../../../contract'

export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { kind?: unknown } | null
  if (!body || typeof body.kind !== 'string' || !isHitKind(body.kind)) {
    return c.json({ error: 'Jenis hit tidak valid.' }, 400)
  }
  await database(c.env).sebarayatRecordHit(body.kind)
  return c.json({ ok: true })
}
