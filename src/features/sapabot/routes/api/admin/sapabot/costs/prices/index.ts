import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const model_id = typeof body?.model_id === 'string' ? body.model_id.trim() : ''
  const input_per_1m = Number(body?.input_per_1m ?? 0)
  const cached_per_1m = Number(body?.cached_per_1m ?? 0)
  const output_per_1m = Number(body?.output_per_1m ?? 0)
  if (!model_id || !Number.isFinite(input_per_1m) || !Number.isFinite(cached_per_1m) || !Number.isFinite(output_per_1m)) {
    return c.json({ error: 'ID model dan tarif per 1 juta token wajib valid.' }, 400)
  }
  await database(c.env).sapabotUpsertAiPrice({ model_id, input_per_1m, cached_per_1m, output_per_1m })
  return c.json({ ok: true })
}
