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
  // Anthropic (keep legacy rates for historical usage)
  'claude-haiku-5-5': { inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 },
  'claude-sonnet-5-6': { inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 },
  'claude-sonnet-5-5': { inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 },
  'claude-opus-5-6': { inputPer1M: 4.0, cachedPer1M: 0.2, outputPer1M: 20.0 },
  'claude-opus-5-5': { inputPer1M: 4.0, cachedPer1M: 0.2, outputPer1M: 20.0 },
  'claude-haiku-4-5-20251001': { inputPer1M: 1.0, cachedPer1M: 0.1, outputPer1M: 5.0 },
  'claude-sonnet-4-5-20250929': { inputPer1M: 3.0, cachedPer1M: 0.3, outputPer1M: 15.0 },
  'claude-sonnet-4-6': { inputPer1M: 3.0, cachedPer1M: 0.3, outputPer1M: 15.0 },
  'claude-opus-4-6': { inputPer1M: 15.0, cachedPer1M: 1.5, outputPer1M: 75.0 },
  // OpenAI (standard short-context rates; keep legacy rates for historical usage)
  'gpt-6-luna': { inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 },
  'gpt-6-sol': { inputPer1M: 2.0, cachedPer1M: 0.2, outputPer1M: 10.0 },
  'gpt-6.1-terra': { inputPer1M: 1.0, cachedPer1M: 0.05, outputPer1M: 5.0 },
  'gpt-6.1-sol': { inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 },
  'gpt-6.2-sol': { inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 },
  'gpt-6-astra': { inputPer1M: 10.0, cachedPer1M: 1.0, outputPer1M: 50.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, cachedPer1M: 0.075, outputPer1M: 0.6 },
  'gpt-4o': { inputPer1M: 2.5, cachedPer1M: 1.25, outputPer1M: 10.0 },
  'gpt-4.1-mini': { inputPer1M: 0.4, cachedPer1M: 0.1, outputPer1M: 1.6 },
  'gpt-4.1': { inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 8.0 },
  // xAI (< 200k prompt tokens; keep legacy rates for historical usage)
  'grok-4.7': { inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 6.0 },
  'grok-4.6': { inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 6.0 },
  'grok-4.5': { inputPer1M: 2.0, cachedPer1M: 0.3, outputPer1M: 6.0 },
  'grok-4.3': { inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 },
  'grok-4.20-0309-non-reasoning': { inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 },
  'grok-4.20-0309-reasoning': { inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 },
  'grok-4.20-non-reasoning': { inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 },
  'grok-4-fast-non-reasoning': { inputPer1M: 0.2, cachedPer1M: 0.05, outputPer1M: 0.5 },
  'grok-3-mini': { inputPer1M: 0.3, cachedPer1M: 0.075, outputPer1M: 0.5 },
  'grok-4': { inputPer1M: 3.0, cachedPer1M: 0.75, outputPer1M: 15.0 },
}

// Longest keys first so "gpt-4o-mini-2024-07-18" matches "gpt-4o-mini" instead of "gpt-4o".
const SORTED_RATE_KEYS = Object.keys(DEFAULT_MODEL_RATES).sort((a, b) => b.length - a.length)

/** Bare model name without routing prefixes (e.g. "openrouter/openai/gpt-6-sol" → "gpt-6-sol"). */
export function bareModelName(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase()
  const slash = trimmed.lastIndexOf('/')
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed
}

function defaultRatesFor(modelId: string): ModelRates | null {
  const exact = DEFAULT_MODEL_RATES[modelId]
  if (exact) return exact
  // Prefix match only on a `-` boundary (dated snapshots or `-latest`), so "grok-4.7" never matches "grok-4".
  const prefix = SORTED_RATE_KEYS.find(k => modelId.startsWith(`${k}-`))
  return prefix ? DEFAULT_MODEL_RATES[prefix]! : null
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
  const full = defaultRatesFor(modelId)
  if (full) return full
  const bare = bareModelName(modelId)
  const bareRates = bare !== modelId ? defaultRatesFor(bare) : null
  if (bareRates) return bareRates
  // OpenAI-compatible gateways often write Claude versions with dots (e.g. "anthropic/claude-haiku-5.5").
  if (bare.startsWith('claude-') && bare.includes('.')) {
    const hyphenated = defaultRatesFor(bare.replaceAll('.', '-'))
    if (hyphenated) return hyphenated
  }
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
