// Voice note transcription using Cloudflare Workers AI (@cf/openai/whisper-large-v3-turbo).
import { downloadTelegramFile } from '../channels/telegram'

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

/** Null when nothing can be read: transcription is off, or nobody spoke. */
export async function transcribeAudio(
  audioUrl: string,
  env: Cloudflare.Env,
  telegramBotToken = '',
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (!env.AI) return null
  const res = audioUrl.startsWith('https://api.telegram.org/')
    ? await downloadTelegramFile(audioUrl, telegramBotToken, fetchImpl)
    : await fetchImpl(audioUrl)
  if (!res.ok) throw new Error(`Gagal mengunduh audio (HTTP ${res.status})`)
  const buf = new Uint8Array(await res.arrayBuffer())
  const base64 = bytesToBase64(buf)
  const run = env.AI.run.bind(env.AI) as unknown as (model: string, input: { audio: string }) => Promise<{ text?: string }>
  const out = await run('@cf/openai/whisper-large-v3-turbo', { audio: base64 })
  return (out?.text ?? '').trim() || null
}
