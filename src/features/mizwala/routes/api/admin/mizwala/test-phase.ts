import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { PHASE_LABELS } from '@/features/mizwala/lib/phases'

/** `{ phase }`: connected screens show that phase for a short while; `{ phase: null }` ends the test. */
export const POST: Handler<Env> = async (c) => {
  const phase = (await jsonInput(c))?.phase
  if (phase !== null && (typeof phase !== 'string' || !(phase in PHASE_LABELS) || phase === 'normal')) return c.json({ error: 'Fase tidak dikenal.' }, 400)
  return c.json(await database(c.env).mizwalaTestPhase(phase))
}
