import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { finishAnyway, testAi } from '@/features/sapabot/agent/ask'
import { noAiMessage, resolvePrimaryEndpoint } from '@/features/sapabot/agent/provider'

/** "Uji koneksi AI": one short request to the configured primary provider using the fast tier. */
export const POST: Handler<Env> = async (c) => {
  const cfg = await database(c.env).sapabotAiConfig()
  const primary = resolvePrimaryEndpoint(cfg, 'fast')
  if (!primary) {
    return c.json({ ok: false, error: noAiMessage(cfg) })
  }

  const started = Date.now()
  try {
    const res = await finishAnyway(c, testAi(
      c.env,
      primary,
      {
        system: [],
        messages: [{ role: 'user', content: 'Jawab dengan satu kata saja: ok' }],
        maxTokens: 16,
      },
      AbortSignal.timeout(20_000),
    ))
    return c.json({
      ok: true,
      provider: res.provider,
      modelId: res.modelId,
      ms: Date.now() - started,
      reply: res.content.trim().slice(0, 200) || 'ok',
    })
  } catch (error) {
    return c.json({
      ok: false,
      provider: primary.provider,
      modelId: primary.modelId,
      error: `Gagal menghubungi penyedia AI: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500),
    })
  }
}
