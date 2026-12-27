import { database } from '@/server/db'
import { syncVectors } from '@/features/sapabot/kb/semantic'
import { ownerOnly } from '@/features/sapabot/owner-only'

/** Only the vectors, which use the owner's Cloudflare allowance. The keyword index follows every save by itself. */
export const POST = ownerOnly('menyinkronkan pencarian makna', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { full?: boolean }
  try {
    if (body?.full) {
      await database(c.env).sapabotResetVectorState()
    }
    const result = await syncVectors(c.env)
    const semantic = await database(c.env).sapabotSemanticStatus()
    return c.json({ ok: true, ...result, semantic })
  } catch (error) {
    console.error('[sapabot/kb] vectors not synced:', error)
    const { bindingsReady } = await database(c.env).sapabotSemanticStatus()
    return c.json({
      ok: false,
      error: bindingsReady
        ? 'Pencarian makna belum bisa dipakai: Workers AI atau Vectorize di akun Cloudflare tidak menjawab, atau jatahnya habis. Bot tetap mencari dengan kata kunci. Coba lagi nanti.'
        : 'Pencarian makna tidak tersedia, karena aplikasi ini dipasang tanpa Workers AI atau Vectorize. Bot tetap mencari dengan kata kunci.',
    }, 502)
  }
})
