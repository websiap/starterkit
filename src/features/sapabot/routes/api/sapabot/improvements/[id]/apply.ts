import { applySuggestion } from '@/features/sapabot/automation/flywheel'
import { ownerOnly } from '@/features/sapabot/owner-only'

export const POST = ownerOnly('menerapkan usulan', async (c) => {
  const ok = await applySuggestion(c.env, c.req.param('id') ?? '')
  if (!ok) return c.json({ error: 'Usulan tidak ditemukan atau sudah diproses.' }, 404)
  return c.json({ ok: true })
})
