import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { relay } from '../../../relay'

// POST /api/relay/upload with X-Relay-Method and X-Relay-Path: a multipart call to the Cloudflare API (the script
// upload, an assets bucket), its body streamed through unread (src/features/installer/relay.ts). Needs a session.
//
// With `X-Relay-Body: json`, a JSON call whose body is over /api/relay's 512 KB limit (the assets upload session of a
// release with many files: its manifest lists every file): the body comes as the form's one `json` part and goes to
// Cloudflare as JSON, under the same list of JSON calls.
export const upload = { maxSize: 60 * 1024 * 1024 }

export const POST: Handler<Env> = async c => {
  const method = c.req.header('X-Relay-Method') ?? ''
  const path = c.req.header('X-Relay-Path') ?? ''
  if (c.req.header('X-Relay-Body') !== 'json') return relay(c, 'multipart', method, path, c.req.raw.body, c.req.header('Content-Type'))
  const part = (await c.req.formData().catch(() => null))?.get('json')
  if (!(part instanceof File)) return c.json({ success: false, errors: [{ code: 400, message: 'Permintaan relay tidak valid.' }], relay: true }, 400)
  return relay(c, 'json', method, path, await part.text(), 'application/json')
}
