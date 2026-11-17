import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { RETURN_PATH } from '../../../deploy/oauth'

// Where Cloudflare sends the user back after "Hubungkan Cloudflare" (the OAuth redirect URI): on to the installer page
// in /app with the same query, where the page exchanges the code (deploy/oauth.ts).
export const GET: Handler<Env> = c => c.redirect(RETURN_PATH + new URL(c.req.url).search)
