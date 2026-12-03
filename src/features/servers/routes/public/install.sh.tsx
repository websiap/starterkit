import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import script from '@/features/servers/install.sh?raw'

/** The agent's install script, pointing at this app's address (`curl -fsSL <app>/install.sh | sudo sh -s <token>`). */
export const GET: Handler<Env> = c => c.body(script.replaceAll('__ORIGIN__', new URL(c.req.url).origin), 200, {
  'Content-Type': 'text/x-shellscript; charset=utf-8',
  'Cache-Control': 'no-store',
})
