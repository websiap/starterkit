// The Telegram Bot API. Used by the routes (setting the bot up) and by the alarm (messages). Approach from the `alerts`
// plugin of usecase/server-manager.

import type { Fetcher } from './webhooks'

const TIMEOUT = 10_000

/** A call that failed. The message never holds the token. `status` is null when there was no answer. */
export class TelegramError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message)
  }

  /** The person blocked the bot or deleted the account: no message will ever arrive in this chat. */
  get chatGone(): boolean {
    return this.status === 403 || (this.status === 400 && /chat not found/i.test(this.message))
  }
}

type Reply = { ok?: boolean; description?: string; result?: unknown }

export async function callTelegram<T>(fetcher: Fetcher, token: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  let response: Response
  try {
    response = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch {
    // The error of a failed fetch may quote the address, which holds the token: say only what happened.
    throw new TelegramError('Telegram tidak bisa dihubungi.', null)
  }
  const reply = await response.json<Reply>().catch(() => null)
  if (!response.ok || !reply?.ok) throw new TelegramError(`Telegram menolak: ${reply?.description ?? `HTTP ${response.status}`}`, response.status)
  return reply.result as T
}
