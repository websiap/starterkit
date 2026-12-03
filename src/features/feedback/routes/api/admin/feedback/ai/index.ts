import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The shared AI provider's state (never the key) and usage per product per day over the last 30 days. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [config, usage] = await Promise.all([db.feedbackAiConfig(), db.feedbackAiUsage(30)])
  return c.json({ baseUrl: config.baseUrl, keySet: !!config.apiKey, model: config.model, usage })
}
