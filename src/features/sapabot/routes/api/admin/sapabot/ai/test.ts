import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { ConnectionCheck, ConnectionTest } from '@/features/sapabot/contract'
import { connectionProblem, finishAnyway, testAi } from '@/features/sapabot/agent/ask'
import { noAiMessage, resolveFallbackEndpoint, resolvePrimaryEndpoint, type ResolvedEndpoint } from '@/features/sapabot/agent/provider'

/**
 * "Uji koneksi": one short request to each model the owner chose, and to the backup. Body `{ changes }`: what the open form
 * holds, checked like a save and laid over what is stored. Nothing of it is saved, logged, or sent back.
 */
export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { changes?: unknown } | null
  const draft = await database(c.env).sapabotDraftAiConfig(body?.changes ?? {})
  if ('errors' in draft) return c.json(draft, 422)
  const { cfg } = draft

  const primary = resolvePrimaryEndpoint(cfg, cfg.modelOverride === 'smart' ? 'smart' : 'fast')
  if (!primary) return c.json<ConnectionTest>({ ok: false, error: noAiMessage(cfg), checks: [] })
  // The other model only when the owner named it: a name typed wrong would show first when a customer is upset.
  const smart = cfg.modelOverride === 'auto' && cfg.modelSmart.trim() ? resolvePrimaryEndpoint(cfg, 'smart') : null
  const backup = resolveFallbackEndpoint(cfg, 'fast')

  const check = async (name: string, endpoint: ResolvedEndpoint): Promise<ConnectionCheck> => {
    const started = Date.now()
    try {
      await finishAnyway(c, testAi(c.env, endpoint, {
        system: [], messages: [{ role: 'user', content: 'Jawab dengan satu kata saja: ok' }], maxTokens: 16,
      }, AbortSignal.timeout(20_000)))
      return { name, ok: true, text: `Terhubung. Model ${endpoint.modelId} menjawab dalam ${Date.now() - started} ms.` }
    } catch (error) {
      return { name, ok: false, text: connectionProblem(error, endpoint) }
    }
  }
  const checks = await Promise.all([
    check('Penyedia AI', primary),
    ...(smart && smart.modelId !== primary.modelId ? [check('Model pintar', smart)] : []),
    ...(backup ? [check('Penyedia cadangan', backup)] : []),
  ])
  return c.json<ConnectionTest>({ ok: checks.every(({ ok }) => ok), checks })
}
