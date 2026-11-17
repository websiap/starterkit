import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { relay } from '../../../relay'

// POST /api/relay {"method":"GET","path":"/accounts"} with the user's token in Authorization: one JSON call to the
// Cloudflare API (src/features/installer/relay.ts). `body`, when present, is sent as JSON.
export const access = 'public'

export const POST: Handler<Env> = async c => {
  const envelope = await c.req.json<{ method?: unknown; path?: unknown; body?: unknown }>().catch(() => null)
  if (!envelope || typeof envelope.method !== 'string' || typeof envelope.path !== 'string') {
    return c.json({ success: false, errors: [{ code: 400, message: 'Permintaan relay tidak valid.' }], relay: true }, 400)
  }
  const hasBody = envelope.body !== undefined
  return relay(c, 'json', envelope.method, envelope.path, hasBody ? JSON.stringify(envelope.body) : null, hasBody ? 'application/json' : undefined)
}
