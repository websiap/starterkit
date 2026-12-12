// POST /api/v1/mcp: the public MCP server (docs/wilayah/SPEC.md, "MCP"). Under the plugin's serverApi prefix, so no
// session and no same-Origin rule: AI apps call it from their servers. The same per-IP rate limit as the endpoints;
// one JSON-RPC message per request (a batch would spend one limit hit on many calls).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { readerOf } from '../../../files'
import { overLimit } from '../../../http'
import { MAX_REQUEST_BYTES, answerMcp } from '../../../mcp'

const NO_STORE = { 'Cache-Control': 'no-store' }
const rpcError = (c: Context<Env>, status: 400 | 413 | 429, code: number, message: string, headers: Record<string, string> = {}) =>
  c.json({ jsonrpc: '2.0', id: null, error: { code, message } }, status, { ...NO_STORE, ...headers })

export async function POST(c: Context<Env>) {
  if (await overLimit(c)) return rpcError(c, 429, -32000, 'Terlalu banyak permintaan. Coba lagi sebentar.', { 'Retry-After': '60' })
  const text = await c.req.text()
  if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) return rpcError(c, 413, -32600, 'Permintaan terlalu besar.')
  let body: unknown
  try { body = JSON.parse(text) } catch { return rpcError(c, 400, -32700, 'Parse error') }
  if (Array.isArray(body)) return rpcError(c, 400, -32600, 'Batch tidak didukung.')
  const answer = await answerMcp(c.req.raw, body, readerOf(c.env, new URL(c.req.url).origin))
  const response = new Response(answer.body, answer)
  response.headers.set('Cache-Control', 'no-store')
  return response
}

// No event stream and no session: the transport would open a stream for GET, so both answer 405 here.
const notAllowed = (c: Context<Env>) => c.json({ error: 'Gunakan POST untuk MCP.' }, 405, { ...NO_STORE, Allow: 'POST, OPTIONS' })
export const GET = notAllowed
export const DELETE = notAllowed
