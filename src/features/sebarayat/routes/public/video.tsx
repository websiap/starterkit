import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { spaPage } from '@/server/spa'

export const GET: Handler<Env> = (c) =>
  spaPage(c, <Script src="/src/features/sebarayat/app/editor/videoEntry.tsx" />)
