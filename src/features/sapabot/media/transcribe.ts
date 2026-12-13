// Voice note transcription using Cloudflare Workers AI (@cf/openai/whisper-large-v3-turbo).
import { unmaskTelegramToken } from '../channels/shared'

export interface TranscriptionResult {
  text: string
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export async function transcribeAudio(
  audioUrl: string,
  env: Cloudflare.Env,
  telegramBotToken = '',
  fetchImpl: typeof fetch = fetch,
): Promise<TranscriptionResult> {
  if (!env.AI) {
    return { text: '(Pelanggan mengirim pesan suara, tetapi transkripsi audio belum aktif.)' }
  }
  const realUrl = unmaskTelegramToken(audioUrl, telegramBotToken)
  const res = await fetchImpl(realUrl)
  if (!res.ok) throw new Error(`Gagal mengunduh audio (HTTP ${res.status})`)
  const buf = new Uint8Array(await res.arrayBuffer())
  const base64 = bytesToBase64(buf)
  const run = env.AI.run.bind(env.AI) as unknown as (model: string, input: { audio: string }) => Promise<{ text?: string }>
  const out = await run('@cf/openai/whisper-large-v3-turbo', { audio: base64 })
  return { text: (out?.text ?? '').trim() }
}
