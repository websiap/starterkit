import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { InstallerConfig } from '../../../contract'

// GET /api/installer/config: what the page needs to start ("Hubungkan Cloudflare" when an OAuth client is set).
export const access = 'public'

export const GET: Handler<Env> = c => c.json({ oauthClientId: c.env.CF_OAUTH_CLIENT_ID || null } satisfies InstallerConfig)
