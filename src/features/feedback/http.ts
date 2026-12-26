import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { clientKey } from '@/features/auth/http'
import { database } from '@/server/db'
import { sseEvent, type AgentEvent, type ConversationFailure, type HelpFailure, type PostFailure, type Product } from './contract'

/** A positive integer from a path parameter or a query/body value, or null. */
export function positiveId(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null
}
export const idParam = (c: Context<Env>, name = 'id') => positiveId(c.req.param(name))

export const bad = (c: Context<Env>, error: string) => c.json({ error }, 400)
export const invalid = (c: Context<Env>, errors: Record<string, string>) => c.json({ error: Object.values(errors)[0], errors }, 400)
export const invalidId = (c: Context<Env>) => bad(c, 'ID tidak valid.')
export const productMissing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)
export const boardMissing = (c: Context<Env>) => c.json({ error: 'Papan tidak ditemukan.' }, 404)
export const siteMissing = (c: Context<Env>) => c.json({ error: 'Situs tidak ditemukan.' }, 404)

/** Counts this caller's use of an action in one product, by IP; false once over `limit` in `windowMs`. */
export const allowed = (c: Context<Env>, productId: number, action: string, limit: number, windowMs: number) =>
  database(c.env).feedbackRateAllowed([{ key: `${productId}:${action}:ip:${clientKey(c)}`, limit }], windowMs)

/**
 * A visitor write counted per visitor (`limit`) and per IP (five times `limit`: many visitors share an IP behind mobile
 * carriers' NAT). The same visitor through two IPs counts once per visitor.
 */
export const visitorAllowed = (c: Context<Env>, productId: number, tokenHash: string, action: string, limit: number, windowMs: number) =>
  database(c.env).feedbackRateAllowed([
    { key: `${productId}:${action}:v:${tokenHash}`, limit },
    { key: `${productId}:${action}:ip:${clientKey(c)}`, limit: limit * 5 },
  ], windowMs)
export const tooMany = (c: Context<Env>) => c.json({ error: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.' }, 429)

/** The additional data the SSO secret is encrypted with, so a ciphertext copied to another product does not decrypt. */
export const ssoSecretKey = (productId: number) => `feedback.sso:${productId}`

/** The header a visitor's browser sends its token in (made by the browser: 32 random bytes, base64url). */
export const VISITOR_HEADER = 'X-Feedback-Visitor'
const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** `SHA-256(product_id:token)` in hex, or null for a token of any other shape. */
export async function visitorTokenHash(productId: number, token: string): Promise<string | null> {
  if (!TOKEN.test(token)) return null
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${productId}:${token}`))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The hashed visitor token of a request: null without one, 'invalid' for a malformed one (answer 400). */
export async function requestVisitor(c: Context<Env>, productId: number): Promise<string | null | 'invalid'> {
  const token = c.req.header(VISITOR_HEADER)
  if (token === undefined || token === '') return null
  return await visitorTokenHash(productId, token) ?? 'invalid'
}

/**
 * The live product of a visitor route (`:slug`) and the caller's hashed token. A missing or archived product answers
 * 404; a malformed token 400; with `needToken`, no token answers 400 too (the browser makes one before its first write).
 */
export async function visitorContext(c: Context<Env>, needToken: boolean): Promise<{ product: Product; tokenHash: string | null } | Response> {
  const product = await database(c.env).feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return productMissing(c)
  const tokenHash = await requestVisitor(c, product.id)
  if (tokenHash === 'invalid' || (needToken && tokenHash === null)) return bad(c, 'Token pengunjung tidak valid. Muat ulang halaman.')
  return { product, tokenHash }
}

/** The staff user acting on a route. */
export const staffActor = (c: Context<Env>, source: 'staff' | 'mcp' = 'staff') => ({ kind: 'staff' as const, userId: c.get('user').id, source })

const FAILURES: Record<PostFailure, [number, string]> = {
  missing: [404, 'Masukan tidak ditemukan.'],
  board: [404, 'Papan tidak ditemukan.'],
  'closed-board': [403, 'Papan ini tidak menerima masukan baru.'],
  'guests-off': [403, 'Masuk lewat aplikasi dulu untuk memberi masukan.'],
  'too-late': [403, 'Sudah tidak bisa diubah: lewat 15 menit, atau orang lain sudah menanggapi.'],
  same: [400, 'Tidak bisa digabungkan ke masukan yang sama.'],
  parent: [400, 'Komentar yang dibalas tidak ditemukan.'],
}

/** The answer for a post write that failed. `guests-off` carries a code, so clients can show "Masuk lewat aplikasi". */
export function postFailed(c: Context<Env>, error: PostFailure) {
  const [status, message] = FAILURES[error]
  return c.json({ error: message, code: error }, status as 400 | 403 | 404)
}

const HELP_FAILURES: Record<HelpFailure, [number, string]> = {
  missing: [404, 'Tidak ditemukan.'],
  collection: [404, 'Koleksi tidak ditemukan.'],
  'has-articles': [409, 'Koleksi ini masih berisi artikel. Pindahkan atau hapus artikelnya dulu.'],
  order: [400, 'Urutan tidak cocok dengan isi koleksi. Muat ulang halaman.'],
  published: [409, 'Catatan rilis ini sudah terbit.'],
  posts: [400, 'Ada masukan tertaut yang tidak ditemukan di produk ini.'],
  admin: [403, 'Catatan rilis yang sudah terbit hanya bisa diubah Pengelola.'],
}

/** The answer for a help center or changelog write that failed. */
export function helpFailed(c: Context<Env>, error: HelpFailure) {
  const [status, message] = HELP_FAILURES[error]
  return c.json({ error: message, code: error }, status as 400 | 403 | 404 | 409)
}

const CONVERSATION_FAILURES: Record<ConversationFailure | 'guests-off', [number, string]> = {
  missing: [404, 'Percakapan tidak ditemukan.'],
  ai: [409, 'Percakapan ini sedang ditangani AI. Ambil alih dulu.'],
  closed: [409, 'Percakapan ini sudah selesai.'],
  busy: [409, 'Asisten masih menjawab. Tunggu sebentar.'],
  'guests-off': [403, 'Masuk lewat aplikasi dulu untuk mengirim pesan.'],
}

/** The answer for a conversation write that failed. */
export function conversationFailed(c: Context<Env>, error: ConversationFailure | 'guests-off') {
  const [status, message] = CONVERSATION_FAILURES[error]
  return c.json({ error: message, code: error }, status as 403 | 404 | 409)
}

/** Daily and hourly limits of visitor writes, per visitor (per IP five times these). */
export const VISITOR_LIMITS = {
  post: [10, 24 * 60 * 60 * 1000],
  comment: [60, 24 * 60 * 60 * 1000],
  vote: [300, 60 * 60 * 1000],
  helpful: [300, 60 * 60 * 1000],
  conversation: [20, 24 * 60 * 60 * 1000],
  message: [200, 24 * 60 * 60 * 1000],
  identify: [60, 60 * 60 * 1000],
} as const satisfies Record<string, readonly [number, number]>

type AiConfig = { baseUrl: string; apiKey: string; model: string }
/** Whether a provider, its key, and a model for this product are set. */
export const aiReady = (config: AiConfig, product: Pick<Product, 'ai_model'>) => !!(config.baseUrl && config.apiKey && (product.ai_model || config.model))

/** Whether the AI answers in this product: switched on for it, and ready. */
export async function aiOn(c: Context<Env>, product: Product) {
  if (!product.ai_enabled) return false
  return aiReady(await database(c.env).feedbackAiConfig(), product)
}

/**
 * The answer to a visitor write that started an AI turn: `text/event-stream` with `first` (the saved thread or
 * message), then the turn's events from `FeedbackAgent`. The turn goes on if the visitor leaves.
 */
export async function agentStream(c: Context<Env>, conversationId: number, runId: number, first: AgentEvent) {
  let turn: ReadableStream<Uint8Array>
  try {
    turn = await c.env.AGENT.get(c.env.AGENT.idFromName(`c:${conversationId}`)).run(conversationId, runId)
  } catch (error) {
    await database(c.env).feedbackFailRun(runId, error instanceof Error ? error.message : String(error))
    turn = new ReadableStream({ start: controller => controller.close() })
  }
  const reader = turn.getReader()
  const body = new ReadableStream<Uint8Array>({
    start: controller => controller.enqueue(sseEvent(first)),
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel: reason => reader.cancel(reason),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } })
}
