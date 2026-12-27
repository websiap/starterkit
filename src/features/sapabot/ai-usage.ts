// What the owner's AI key was used for (`sb_ai_usage`): one row for each day, purpose, and model, so the month is summed
// from a few rows and never from the messages. The only source of the month's cost: `sb_messages.cost_usd` is not added.
// Runs inside Durable Object `Db`; `agent/ask.ts` is the other half.
import type { AiCall, AiPurpose, AiPriceRow } from './contract'
import { costOfUsage, startOfMonthMs } from './pricing'

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Kept until something is recorded, and at most a minute: every AI turn and every incoming message may ask. */
const monthCache = new WeakMap<SqlStorage, { usd: number; month: number; until: number }>()

/** The month's AI cost in USD, for the report and for the owner's limit. */
export function monthAiCostUsd(sql: SqlStorage, now = Date.now()): number {
  const month = startOfMonthMs(now)
  const kept = monthCache.get(sql)
  if (kept && kept.month === month && kept.until > now) return kept.usd
  const { usd } = sql.exec<{ usd: number }>('SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM sb_ai_usage WHERE day >= ?', dayOf(month)).one()
  monthCache.set(sql, { usd, month, until: now + 60_000 })
  return usd
}

export function listAiPrices(sql: SqlStorage): AiPriceRow[] {
  return sql
    .exec<{ model_id: string; input_per_1m: number; cached_per_1m: number; output_per_1m: number }>(
      'SELECT model_id, input_per_1m, cached_per_1m, output_per_1m FROM sb_ai_prices ORDER BY model_id',
    )
    .toArray()
}

/** Adds requests to today's rows, at the prices of now. */
export function recordAiUsage(sql: SqlStorage, purpose: AiPurpose, calls: AiCall[], now = Date.now()) {
  if (calls.length === 0) return
  const prices = listAiPrices(sql)
  for (const { model, usage } of calls) {
    sql.exec(
      `INSERT INTO sb_ai_usage (day, purpose, model, calls, input_tokens, cached_tokens, output_tokens, cost_usd)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT(day, purpose, model) DO UPDATE SET calls = calls + 1, input_tokens = input_tokens + excluded.input_tokens,
         cached_tokens = cached_tokens + excluded.cached_tokens, output_tokens = output_tokens + excluded.output_tokens,
         cost_usd = cost_usd + excluded.cost_usd`,
      dayOf(now), purpose, model, usage.input, usage.cached, usage.output, costOfUsage(model, usage, prices),
    )
  }
  monthCache.delete(sql)
}

export type UsageSum = { calls: number; input_tokens: number; cached_tokens: number; output_tokens: number; cost_usd: number }

export function usageSince<K extends 'purpose' | 'model'>(sql: SqlStorage, by: K, sinceMs: number): (UsageSum & Record<K, string>)[] {
  return sql.exec<UsageSum & Record<K, string>>(
    `SELECT ${by}, SUM(calls) AS calls, SUM(input_tokens) AS input_tokens, SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd
     FROM sb_ai_usage WHERE day >= ? GROUP BY ${by} ORDER BY cost_usd DESC, ${by}`,
    dayOf(sinceMs),
  ).toArray()
}
