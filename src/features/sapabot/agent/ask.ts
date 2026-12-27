// Every request to the owner's AI goes through here or through `answerTurn` (agent.ts), so that its cost is counted.
import type { Context } from 'hono'
import { database } from '@/server/db'
import type { AiCall, AiPurpose, ResolvedAiConfig } from '../contract'
import { complete, completeWithFailover, ProviderError, type CompletionRequest, type FailoverCompletionResult, type FailoverOptions } from './client'
import { backgroundRefusal, resolveFallbackEndpoint, resolvePrimaryEndpoint, type ResolvedEndpoint } from './provider'

/** Runs `ask` and counts every request it made, failed ones too. The money is spent: a count that fails is only logged. */
async function counted<T>(env: Cloudflare.Env, purpose: AiPurpose, ask: (onUsage: (call: AiCall) => void) => Promise<T>): Promise<T> {
  const calls: AiCall[] = []
  try {
    return await ask(call => calls.push(call))
  } finally {
    if (calls.length) {
      await database(env).sapabotRecordAiUsage(purpose, calls).catch(err => console.error(`[sapabot/costs] ${purpose} not counted:`, err))
    }
  }
}

export const askAi = (
  env: Cloudflare.Env, purpose: AiPurpose, primary: ResolvedEndpoint, fallback: ResolvedEndpoint | null, req: CompletionRequest, opts: FailoverOptions = {},
): Promise<FailoverCompletionResult> => counted(env, purpose, onUsage => completeWithFailover(primary, fallback, req, { ...opts, onUsage }))

/** One request without a second try, for "Uji koneksi AI". */
export const testAi = (env: Cloudflare.Env, primary: ResolvedEndpoint, req: CompletionRequest, signal: AbortSignal) =>
  counted(env, 'test', onUsage => complete(primary, req, { signal, onUsage }))

/** Lets paid work end, and be counted, when the person closes the page meanwhile. */
export function finishAnyway<T>(c: Context, work: Promise<T>): Promise<T> {
  c.executionCtx.waitUntil(work.catch(() => {}))
  return work
}

/** What staff read when the provider refuses. The provider's own words go to the log. */
function providerProblem(error: unknown): string {
  const status = error instanceof ProviderError ? error.status : undefined
  if (status === 401 || status === 403) return 'Penyedia AI menolak kuncinya. Pemilik bisa memeriksa kunci API di Pengaturan, bagian Penyedia AI.'
  if (status === 402 || status === 429) return 'Penyedia AI menolak: saldo atau kuotanya mungkin habis. Pemilik bisa memeriksanya di akun penyedia AI, lalu coba lagi.'
  return 'Penyedia AI tidak menjawab dengan benar. Coba lagi nanti, atau minta Pemilik memeriksa Pengaturan, bagian Penyedia AI.'
}

const MAX_FAILURES = 3

/**
 * The AI for work that no customer waits for (analysis, improvements, follow-up): the limit is read again before each
 * request, and stops this work whatever the owner chose for answers. Call `ready` first, then `ask`.
 */
export class BackgroundAi {
  /** Why nothing more is asked. */
  stopped: string | null = null
  /** Why the last request brought nothing. */
  failure: string | null = null
  #cfg: ResolvedAiConfig | null = null
  #failures = 0

  constructor(readonly env: Cloudflare.Env, readonly purpose: AiPurpose, readonly fetchImpl?: typeof fetch) {}

  get problem(): string | null {
    return this.stopped ?? this.failure
  }

  async ready(): Promise<boolean> {
    if (this.stopped) return false
    this.#cfg = await database(this.env).sapabotAiConfig()
    this.stopped = backgroundRefusal(this.#cfg)
    return !this.stopped
  }

  /** Null when the provider failed. After three failures in a row the rest would fail too. */
  async ask(messages: CompletionRequest['messages'], opts: { temperature: number; maxTokens: number; system?: string[] }): Promise<{ content: string; modelId: string } | null> {
    const cfg = this.#cfg!
    try {
      const res = await askAi(
        this.env, this.purpose, resolvePrimaryEndpoint(cfg, 'fast')!, resolveFallbackEndpoint(cfg, 'fast'),
        { system: opts.system ?? [], messages, temperature: opts.temperature, maxTokens: opts.maxTokens },
        { fetchImpl: this.fetchImpl, retryDelayMs: this.fetchImpl ? 0 : undefined, signal: AbortSignal.timeout(30_000) },
      )
      // An empty 200 without tokens, as from a wrong address, is no answer.
      if (!res.content.trim() && !(res.usage.input + res.usage.output)) throw new ProviderError('empty answer')
      this.#failures = 0
      return res
    } catch (err) {
      console.error(`[sapabot/${this.purpose}] AI failed:`, err)
      this.failure = providerProblem(err)
      if (++this.#failures >= MAX_FAILURES) this.stopped = this.failure
      return null
    }
  }

  /** The AI answered, but not in the form that was asked for. */
  unusable(why: string) {
    this.failure = why
  }
}
