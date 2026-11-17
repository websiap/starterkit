import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { relay } from '../../../relay'

// POST /api/relay/upload with X-Relay-Method and X-Relay-Path: a multipart call to the Cloudflare API (the script
// upload, an assets bucket), its body streamed through unread (src/features/installer/relay.ts).
export const access = 'public'
export const upload = { maxSize: 60 * 1024 * 1024 }

export const POST: Handler<Env> = c =>
  relay(c, 'multipart', c.req.header('X-Relay-Method') ?? '', c.req.header('X-Relay-Path') ?? '', c.req.raw.body, c.req.header('Content-Type'))
