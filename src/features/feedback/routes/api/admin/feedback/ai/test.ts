import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { complete } from '@/features/feedback/agent/client'

/** "Uji koneksi": one short request to the provider with the default model. */
export const POST: Handler<Env> = async (c) => {
  const config = await database(c.env).feedbackAiConfig()
  if (!config.baseUrl || !config.apiKey || !config.model) return c.json({ ok: false, error: 'Base URL, API key, dan model bawaan harus diisi dulu.' })
  const started = Date.now()
  try {
    const result = await complete(config, [{ role: 'user', content: 'Reply with the single word: ok' }], [], () => {}, AbortSignal.timeout(20_000))
    return c.json({ ok: true, ms: Date.now() - started, reply: result.content.slice(0, 200) })
  } catch (error) {
    return c.json({ ok: false, error: `Gagal: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500) })
  }
}
