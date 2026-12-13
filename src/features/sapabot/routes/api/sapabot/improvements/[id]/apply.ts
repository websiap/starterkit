import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { applySuggestion } from '@/features/sapabot/automation/flywheel'

export const POST: Handler<Env> = async (c) => {
  const ok = await applySuggestion(c.env, c.req.param('id') ?? '')
  if (!ok) return c.json({ error: 'Usulan tidak ditemukan atau sudah diproses.' }, 404)
  return c.json({ ok: true })
}
