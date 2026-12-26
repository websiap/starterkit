import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { spaPage } from '@/server/spa'
import type { Env } from '@/server/types'

/** Public kiosk page (/layar) for paired kitchen displays and customer displays. */
export const GET: Handler<Env> = c => spaPage(c, <Script src="/src/features/resto/app/kiosk/entry.tsx" />)
