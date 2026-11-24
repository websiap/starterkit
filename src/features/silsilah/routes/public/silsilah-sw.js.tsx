import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { OFFLINE_WORKER } from '@/features/silsilah/offline-worker'

/** The service worker for offline reading. It must come from the site root to cover `/app`. */
export const GET: Handler<Env> = (c) => c.body(OFFLINE_WORKER, 200, {
  'Content-Type': 'application/javascript; charset=utf-8',
  'Cache-Control': 'no-cache',
  'Service-Worker-Allowed': '/',
})
