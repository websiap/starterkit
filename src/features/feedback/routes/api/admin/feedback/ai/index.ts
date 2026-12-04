import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { AI_USAGE_PERIODS, type AiUsagePeriod } from '@/features/feedback/contract'
import { bad } from '@/features/feedback/http'

/**
 * `?days=7|30|90&offset=<minutes>`: the shared AI provider's state (never the key), the usage report, and semantic
 * search's state. `offset` is
 * the browser's `Date.getTimezoneOffset()`, so days are the admin's local days; default 30 days in UTC.
 */
export const GET: Handler<Env> = async (c) => {
  const days = Number(c.req.query('days') ?? 30)
  const offset = Number(c.req.query('offset') ?? 0)
  if (!AI_USAGE_PERIODS.includes(days as AiUsagePeriod)) return bad(c, 'Periode tidak valid.')
  if (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60) return bad(c, 'Zona waktu tidak valid.')
  const db = database(c.env)
  const [config, report, semantic] = await Promise.all([db.feedbackAiConfig(), db.feedbackAiUsage(days as AiUsagePeriod, offset), db.feedbackSemanticStatus()])
  return c.json({ baseUrl: config.baseUrl, keySet: !!config.apiKey, model: config.model, report, semantic })
}
