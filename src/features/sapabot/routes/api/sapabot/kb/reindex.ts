import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { syncVectors } from '@/features/sapabot/kb/semantic'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { full?: boolean }
  try {
    if (body?.full) {
      await database(c.env).sapabotResetVectorState()
    }
    const result = await syncVectors(c.env)
    const semantic = await database(c.env).sapabotSemanticStatus()
    return c.json({ ok: true, ...result, semantic })
  } catch (error) {
    return c.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gagal sinkronisasi vektor.' },
      502,
    )
  }
}
