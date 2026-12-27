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
    console.error('[sapabot/kb] vectors not synced:', error)
    const { bindingsReady } = await database(c.env).sapabotSemanticStatus()
    return c.json({
      ok: false,
      error: bindingsReady
        ? 'Pencarian makna belum bisa dipakai: Workers AI atau Vectorize di akun Cloudflare tidak menjawab, atau jatahnya habis. Bot tetap mencari dengan kata kunci. Coba lagi nanti.'
        : 'Pencarian makna tidak tersedia, karena aplikasi ini dipasang tanpa Workers AI atau Vectorize. Bot tetap mencari dengan kata kunci.',
    }, 502)
  }
}
