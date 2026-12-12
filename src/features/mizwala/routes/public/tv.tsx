import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { spaPage } from '@/server/spa'
import type { Env } from '@/server/types'

// The TV display. It holds no account data (only the public settings), so the service worker (public/tv-sw.js) may
// keep it for offline starts; src/project/head.tsx marks it for that.
export const GET: Handler<Env> = c => spaPage(c, <Script src="/src/features/mizwala/tv/entry.tsx" />)
