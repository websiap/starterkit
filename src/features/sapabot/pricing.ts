// Token cost accounting and monthly budget guard for SapaBot.
// Adapted in spirit from santmun/forja (MIT).
import type { AiPriceRow, ModelTier, ResolvedAiConfig } from './contract'

export interface ModelRates {
  inputPer1M: number
  cachedPer1M: number
  outputPer1M: number
}

export interface TokenUsage {
  input: number
  cached?: number
  output: number
}

/** Built-in USD / 1M token rates for common models; overridden by rows in `sb_ai_prices`. */
export const DEFAULT_MODEL_RATES: Record<string, ModelRates> = {
  'claude-haiku-4-5-20251001': { inputPer1M: 1.0, cachedPer1M: 0.1, outputPer1M: 5.0 },
  'claude-sonnet-4-5-20250929': { inputPer1M: 3.0, cachedPer1M: 0.3, outputPer1M: 15.0 },
  'claude-sonnet-4-6': { inputPer1M: 3.0, cachedPer1M: 0.3, outputPer1M: 15.0 },
  'claude-opus-4-6': { inputPer1M: 15.0, cachedPer1M: 1.5, outputPer1M: 75.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, cachedPer1M: 0.075, outputPer1M: 0.6 },
  'gpt-4o': { inputPer1M: 2.5, cachedPer1M: 1.25, outputPer1M: 10.0 },
  'gpt-4.1-mini': { inputPer1M: 0.4, cachedPer1M: 0.1, outputPer1M: 1.6 },
  'gpt-4.1': { inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 8.0 },
  'grok-4-fast-non-reasoning': { inputPer1M: 0.2, cachedPer1M: 0.05, outputPer1M: 0.5 },
  'grok-3-mini': { inputPer1M: 0.3, cachedPer1M: 0.075, outputPer1M: 0.5 },
  'grok-4': { inputPer1M: 3.0, cachedPer1M: 0.75, outputPer1M: 15.0 },
}

export function ratesForModel(modelId: string, customPrices: AiPriceRow[] = []): ModelRates {
  const custom = customPrices.find(p => p.model_id === modelId)
  if (custom) {
    return {
      inputPer1M: custom.input_per_1m,
      cachedPer1M: custom.cached_per_1m,
      outputPer1M: custom.output_per_1m,
    }
  }
  const exact = DEFAULT_MODEL_RATES[modelId]
  if (exact) return exact
  // Prefix match for dated snapshots (e.g. "gpt-4o-mini-2024-07-18").
  const prefix = Object.keys(DEFAULT_MODEL_RATES).find(k => modelId.startsWith(k))
  if (prefix) return DEFAULT_MODEL_RATES[prefix]!
  // Conservative fallback when an unknown custom model is used.
  return { inputPer1M: 0.5, cachedPer1M: 0.1, outputPer1M: 1.5 }
}

export function costOfUsage(modelId: string, usage: TokenUsage, customPrices: AiPriceRow[] = []): number {
  const r = ratesForModel(modelId, customPrices)
  const cached = Math.max(0, usage.cached ?? 0)
  const uncachedInput = Math.max(0, usage.input - cached)
  const output = Math.max(0, usage.output)
  return (uncachedInput * r.inputPer1M + cached * r.cachedPer1M + output * r.outputPer1M) / 1_000_000
}

export interface BudgetGuardResult {
  tier: ModelTier
  downgraded: boolean
}

/** Whether the month's cost is at the owner's limit. A limit of 0 is none. */
export const budgetReached = ({ monthSpentUsd, monthlyBudgetUsd }: Pick<ResolvedAiConfig, 'monthSpentUsd' | 'monthlyBudgetUsd'>) =>
  monthlyBudgetUsd > 0 && monthSpentUsd >= monthlyBudgetUsd

/** Whether the used-up budget stops the AI, by the setting "Saat batas biaya AI tercapai". */
export function budgetStopsAi(cfg: Pick<ResolvedAiConfig, 'overBudget' | 'monthSpentUsd' | 'monthlyBudgetUsd'>): boolean {
  return cfg.overBudget === 'stop' && budgetReached(cfg)
}

/**
 * At or above the monthly USD cap, downgrade `smart` to `fast` so the bot never goes silent over money.
 * `monthlyBudgetUsd <= 0` means no cap.
 */
export function applyBudgetGuard(
  tier: ModelTier,
  monthSpentUsd: number,
  monthlyBudgetUsd: number,
): BudgetGuardResult {
  if (budgetReached({ monthSpentUsd, monthlyBudgetUsd }) && tier === 'smart') {
    return { tier: 'fast', downgraded: true }
  }
  return { tier, downgraded: false }
}

/** Start of the current UTC calendar month in ms epoch. */
export function startOfMonthMs(now = Date.now()): number {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
}
