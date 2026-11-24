import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { spaPage } from '@/server/spa'

// The branch screen (SPEC 8.4): no session. It pairs itself by code, then shows the rotating attendance QR.
export const GET: Handler<Env> = (c) => {
  c.header('Cache-Control', 'no-store')
  return spaPage(c, <Script src="/src/features/bimbel/kiosk-entry.tsx" />)
}
