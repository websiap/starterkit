// Token usage / cost reports, custom model pricing CRUD, and quick agent toggles (runs inside Db).
import { getSetting } from '@/features/settings/read'
import type { AiPriceRow } from './contract'
import { ALL_TOOL_NAMES, type ToolName } from './agent/tools'
import { startOfMonthMs } from './pricing'

export type ModelUsageRow = {
  model_used: string
  turns: number
  input_tokens: number
  cached_tokens: number
  output_tokens: number
  cost_usd: number
}

export interface CostReport {
  days: number
  monthSpentUsd: number
  monthlyBudgetUsd: number
  byModel: ModelUsageRow[]
  customPrices: AiPriceRow[]
}

export function getCostReport(sql: SqlStorage, days = 30, now = Date.now()): CostReport {
  const since = now - Math.max(1, Math.min(365, days)) * 24 * 60 * 60 * 1000
  const byModel = sql
    .exec<ModelUsageRow>(
      `SELECT COALESCE(model_used, 'unknown') AS model_used,
              COUNT(*) AS turns,
              COALESCE(SUM(input_tokens), 0) AS input_tokens,
              COALESCE(SUM(cached_input_tokens), 0) AS cached_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(cost_usd), 0) AS cost_usd
       FROM sb_messages
       WHERE role = 'assistant' AND created_at >= ? AND model_used IS NOT NULL
       GROUP BY model_used
       ORDER BY cost_usd DESC`,
      since,
    )
    .toArray()

  const monthSpentUsd =
    sql
      .exec<{ total: number | null }>('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM sb_messages WHERE created_at >= ? AND cost_usd > 0', startOfMonthMs(now))
      .toArray()[0]?.total ?? 0

  const customPrices = sql
    .exec<{ model_id: string; input_per_1m: number; cached_per_1m: number; output_per_1m: number }>(
      'SELECT model_id, input_per_1m, cached_per_1m, output_per_1m FROM sb_ai_prices ORDER BY model_id',
    )
    .toArray()

  return {
    days,
    monthSpentUsd: Number(monthSpentUsd),
    monthlyBudgetUsd: getSetting(sql, 'sapabot.aiMonthlyBudgetUsd'),
    byModel,
    customPrices,
  }
}

export function upsertAiPrice(sql: SqlStorage, input: AiPriceRow) {
  sql.exec(
    `INSERT INTO sb_ai_prices (model_id, input_per_1m, cached_per_1m, output_per_1m, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(model_id) DO UPDATE SET
       input_per_1m = excluded.input_per_1m,
       cached_per_1m = excluded.cached_per_1m,
       output_per_1m = excluded.output_per_1m,
       updated_at = excluded.updated_at`,
    input.model_id.trim(),
    input.input_per_1m,
    input.cached_per_1m,
    input.output_per_1m,
    Date.now(),
  )
}

export function deleteAiPrice(sql: SqlStorage, modelId: string): boolean {
  const exists = sql.exec<{ model_id: string }>('SELECT model_id FROM sb_ai_prices WHERE model_id = ?', modelId).toArray()[0]
  if (!exists) return false
  sql.exec('DELETE FROM sb_ai_prices WHERE model_id = ?', modelId)
  return true
}

export function setMonthlyBudgetUsd(sql: SqlStorage, usd: number) {
  const clamped = Math.max(0, Math.min(10_000, Number.isFinite(usd) ? usd : 0))
  sql.exec(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('sapabot.aiMonthlyBudgetUsd', ?, datetime('now'), NULL)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    JSON.stringify(clamped),
  )
}

export function toggleToolEnabled(sql: SqlStorage, toolName: string): { ok: boolean; disabledTools: string[] } {
  if (!(ALL_TOOL_NAMES as readonly string[]).includes(toolName)) {
    return { ok: false, disabledTools: [] }
  }
  const current = new Set(
    getSetting(sql, 'sapabot.disabledTools')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  )
  if (current.has(toolName as ToolName)) current.delete(toolName as ToolName)
  else current.add(toolName as ToolName)
  const list = [...current]
  sql.exec(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('sapabot.disabledTools', ?, datetime('now'), NULL)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    JSON.stringify(list.join(',')),
  )
  return { ok: true, disabledTools: list }
}

export function setGlobalBotPaused(sql: SqlStorage, paused: boolean) {
  sql.exec(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('sapabot.botPaused', ?, datetime('now'), NULL)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    JSON.stringify(paused),
  )
}
