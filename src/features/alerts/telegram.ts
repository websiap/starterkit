// The Bot API call, from server-manager's alerts plugin. Plain text messages (no parse_mode): site names need no
// escaping. Runs in the Durable Object, between writes (never inside `ctx.write`).

const TIMEOUT_MS = 10_000

/** Server only: holds the bot token. Never returned by a route or logged. */
export type TelegramTarget = { token: string; chatId: string }

/** A refusal from Telegram. Its message never holds the token. */
export class TelegramError extends Error {}

export async function sendTelegram(target: TelegramTarget, text: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(`https://api.telegram.org/bot${target.token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: target.chatId, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    // A failed fetch's error may quote the URL, which holds the token: say only what happened.
    throw new TelegramError('Telegram tidak bisa dihubungi.')
  }
  const reply = await response.json().catch(() => null) as { ok?: boolean; description?: string; parameters?: { migrate_to_chat_id?: number } } | null
  if (!response.ok || !reply?.ok) {
    const reason = (reply?.description || `HTTP ${response.status}`).slice(0, 200)
    const moved = reply?.parameters?.migrate_to_chat_id
    throw new TelegramError(moved ? `${reason}. Grup ini pindah: ganti chat id menjadi ${moved}.` : reason)
  }
}
