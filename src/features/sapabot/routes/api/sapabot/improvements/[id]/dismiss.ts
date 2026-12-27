import { database } from '@/server/db'
import { ownerOnly } from '@/features/sapabot/owner-only'

export const POST = ownerOnly('mengabaikan usulan', async (c) => {
  const ok = await database(c.env).sapabotSetSuggestionStatus(c.req.param('id') ?? '', 'dismissed')
  if (!ok) return c.json({ error: 'Usulan tidak ditemukan.' }, 404)
  return c.json({ ok: true })
})
