import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { spaPage } from '@/server/spa'

// Where Cloudflare sends the user back after "Hubungkan Cloudflare" (the OAuth redirect URI): the same page.
export const GET: Handler<Env> = c => spaPage(c, <Script src="/src/features/installer/installer.tsx" />)
