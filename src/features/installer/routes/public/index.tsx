import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { spaPage } from '@/server/spa'

// The installer page. It works without an account on this site: "Hubungkan Cloudflare" is the only login.
export const GET: Handler<Env> = c => spaPage(c, <Script src="/src/features/installer/installer.tsx" />)
