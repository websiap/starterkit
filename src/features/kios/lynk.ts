// lynk.id's Open API, read with the seller's own key (SPEC 21; https://api.lynk.id/openapi.yaml). Runs in the Worker's
// import routes, never in the Durable Object. The key arrives with each request, goes to api.lynk.id only (a redirect
// is not followed), and is in no message, log line, or answer.
import { readCapped } from './media'

export const LYNK_MESSAGES = {
  keyFormat: 'API key harus diawali lynk_sk_.',
  keyInvalid: 'API key tidak valid.',
  keyExpired: 'API key sudah kedaluwarsa. Buat yang baru di lynk.id.',
  disabled: 'Akses API akun lynk.id ini belum aktif.',
  missing: 'Produk ini tidak ditemukan lagi di lynk.id.',
  limited: 'Terlalu banyak permintaan ke lynk.id.',
  down: 'lynk.id sedang tidak bisa dihubungi. Coba lagi nanti.',
} as const

/** `stop`: no other product can work either (the key). `retryAfter`: seconds to wait before the same request. */
export type LynkFailure = { ok: false; error: string; status: 404 | 422 | 429 | 502; stop?: true; retryAfter?: number }
export type LynkAnswer<T> = { ok: true; value: T } | LynkFailure

const BASE = 'https://api.lynk.id/v1'
const TIMEOUT_MS = 15_000, ANSWER_BYTES = 8 * 1024 * 1024
/** 100 products a page; the Free Plan allows a request 50 outgoing requests. */
const MAX_PAGES = 45

/** A key as typed, or null. */
export const lynkKey = (value: unknown) => (typeof value === 'string' && /^lynk_sk_[\w-]{1,200}$/.test(value.trim()) ? value.trim() : null)
/** A `block_id` that is safe in a path, or null. */
export const lynkId = (value: unknown) => (typeof value === 'string' && /^[\w-]{1,100}$/.test(value) ? value : null)

export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const down: LynkFailure = { ok: false, error: LYNK_MESSAGES.down, status: 502 }

async function get(key: string, path: string): Promise<LynkAnswer<Record<string, unknown>>> {
  let response: Response, body: unknown
  try {
    response = await fetch(BASE + path, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } })
    const bytes = await readCapped(response.body, ANSWER_BYTES)
    body = bytes && JSON.parse(new TextDecoder().decode(bytes))
  } catch { body = null }
  const answer = isRecord(body) ? body : {}
  const status = response! ? response!.status : 0
  if (status === 401) return { ok: false, error: answer.code === 'API_KEY_EXPIRED' ? LYNK_MESSAGES.keyExpired : LYNK_MESSAGES.keyInvalid, status: 422, stop: true }
  if (status === 403) return { ok: false, error: LYNK_MESSAGES.disabled, status: 422, stop: true }
  if (status === 404) return { ok: false, error: LYNK_MESSAGES.missing, status: 404 }
  if (status === 429) {
    const seconds = Number(response!.headers.get('Retry-After'))
    return { ok: false, error: LYNK_MESSAGES.limited, status: 429, retryAfter: seconds > 0 ? Math.min(Math.ceil(seconds), 300) : 60 }
  }
  return status === 200 && isRecord(answer.data) ? { ok: true, value: answer.data } : down
}

/** Every product block, page after page until `next_cursor` is null: a short page is not the end (TC-48). */
export async function lynkBlocks(key: string): Promise<LynkAnswer<{ items: Record<string, unknown>[]; complete: boolean }>> {
  const items: Record<string, unknown>[] = [], seen = new Set<string>()
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer: LynkAnswer<Record<string, unknown>> = await get(key, `/blocks?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
    if (!answer.ok) return answer
    if (Array.isArray(answer.value.items)) items.push(...answer.value.items.filter(isRecord))
    const next: unknown = answer.value.next_cursor
    if (typeof next !== 'string' || !next) return { ok: true, value: { items, complete: true } }
    if (seen.has(next)) break // the same page again and again
    seen.add(next)
    cursor = next
  }
  return { ok: true, value: { items, complete: false } }
}

/** One product block with its description, add-ons, and questions. */
export const lynkBlock = (key: string, id: string) => get(key, `/blocks/${encodeURIComponent(id)}`)
