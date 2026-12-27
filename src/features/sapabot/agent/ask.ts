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
): Promise<FailoverCompletionResult> => counted(env, purpose, onUsage => completeWithFailover(primary, fallback, req, {
  ...opts,
  onUsage: call => {
    onUsage(call)
    opts.onUsage?.(call)
  },
}))

/** One request without a second try, for "Uji koneksi". */
export const testAi = (env: Cloudflare.Env, endpoint: ResolvedEndpoint, req: CompletionRequest, signal: AbortSignal) =>
  counted(env, 'test', async onUsage => answered(await complete(endpoint, req, { signal, onUsage })))

/** Lets paid work end, and be counted, when the person closes the page meanwhile. */
export function finishAnyway<T>(c: Context, work: Promise<T>): Promise<T> {
  c.executionCtx.waitUntil(work.catch(() => {}))
  return work
}

type Failure = 'key' | 'credit' | 'model' | 'address' | 'slow' | 'down'

/** Why a request failed, as far as it can be told from the status and the provider's words: each provider has its own. */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof ProviderError)) return error instanceof Error && /^(?:Timeout|Abort)Error$/.test(error.name) ? 'slow' : 'address'
  const { status, message } = error
  if (status === 402 || status === 429 || /credit|quota|billing|balance|spending limit/i.test(message)) return 'credit'
  if (status === 401 || status === 403 || /api[ _-]?key/i.test(message)) return 'key'
  if ((status === undefined || (status >= 400 && status < 500)) && /model/i.test(message)) return 'model'
  // 200 without an AI's answer, a page that is not there, and Cloudflare's 52x and 530 for a server that is not there.
  if (status === 200 || status === 404 || status === 405 || (status && status >= 520)) return 'address'
  return 'down'
}

/** What staff read when the provider refuses. The provider's own words go to the log. */
export function providerProblem(error: unknown): string {
  const where = 'Pemilik bisa memeriksanya di Agen Saya, bagian Koneksi AI.'
  switch (failureOf(error)) {
    case 'key': return `Penyedia AI menolak kuncinya. ${where}`
    case 'credit': return 'Penyedia AI menolak: saldo atau kuotanya mungkin habis. Pemilik bisa memeriksanya di akun penyedia AI, lalu coba lagi.'
    case 'model': return `Penyedia AI tidak mengenal modelnya. ${where}`
    default: return 'Penyedia AI tidak menjawab dengan benar. Coba lagi nanti, atau minta Pemilik memeriksa Koneksi AI di Agen Saya.'
  }
}

/** The same for "Uji koneksi", which the Pemilik presses to find out what to change. Never holds the provider's words: they may repeat the key. */
export function connectionProblem(error: unknown, { modelId, baseUrl }: ResolvedEndpoint): string {
  switch (failureOf(error)) {
    case 'key': return 'Kunci API ditolak. Salin ulang kuncinya, dan pastikan cocok dengan penyedia yang dipilih.'
    case 'credit': return 'Kunci diterima, tetapi saldo atau kuota di akun penyedia AI habis, atau permintaannya terlalu sering. Periksa tagihan di akun penyedia.'
    case 'model': return `Model "${modelId}" tidak bisa dipakai di penyedia ini. Periksa nama modelnya, atau kosongkan untuk memakai model bawaan.`
    case 'address': return `Tidak ada layanan AI yang menjawab di ${baseUrl}. Periksa Alamat API: biasanya berakhir dengan /v1.`
    case 'slow': return 'Penyedia AI tidak menjawab dalam 20 detik. Coba lagi, atau periksa Alamat API.'
    case 'down': return 'Penyedia AI sedang bermasalah atau menolak permintaannya. Coba lagi beberapa menit lagi.'
  }
}

/** An empty 200 without tokens, as from a wrong address, is no answer. */
function answered<T extends { content: string; usage: AiCall['usage'] }>(res: T): T {
  if (!res.content.trim() && !(res.usage.input + res.usage.output)) throw new ProviderError('empty answer', 200)
  return res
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
      answered(res)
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
