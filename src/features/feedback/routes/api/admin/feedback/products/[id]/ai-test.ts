import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAiTestInput, sseEvent, type TestEvent } from '@/features/feedback/contract'
import { runAiTest } from '@/features/feedback/agent/trial'
import { bad, idParam, invalid, invalidId, productMissing } from '@/features/feedback/http'

/**
 * "Uji asisten" (docs/feedback/PLAN.md, "Phase 5d"): `{ messages, draft }`, answered as an event stream (a turn's
 * events, plus `trace` and `usage`). Nothing is stored but the tokens; works with the product's AI off.
 */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const parsed = parseAiTestInput(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const db = database(c.env)
  const [context, config] = await Promise.all([db.feedbackProductContext(id), db.feedbackAiConfig()])
  if (!context) return productMissing(c)
  const model = parsed.input.draft.model || config.model
  if (!config.baseUrl || !config.apiKey || !model) return bad(c, 'Penyedia AI belum lengkap. Atur di Asisten AI.')

  let controller!: ReadableStreamDefaultController<Uint8Array>
  let open = true
  const body = new ReadableStream<Uint8Array>({ start: value => { controller = value }, cancel: () => { open = false } })
  const emit = (event: TestEvent) => {
    if (!open) return
    try { controller.enqueue(sseEvent(event)) } catch { open = false }
  }
  // Runs to its end (and records its tokens) even when the admin leaves the page.
  c.executionCtx.waitUntil(runAiTest(c.env, db, context, { baseUrl: config.baseUrl, apiKey: config.apiKey, model }, parsed.input, emit)
    .catch(error => emit({ t: 'error', text: `Uji gagal: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500) }))
    .finally(() => { if (open) try { controller.close() } catch { /* already gone */ } }))
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } })
}
