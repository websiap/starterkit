import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { spaPage } from '@/server/spa'
import type { Env } from '@/server/types'

// The participant's pages are one small bundle, apart from the staff app; app/exam/entry.tsx looks at the address.
export const GET: Handler<Env> = c => spaPage(c, <Script src="/src/features/ujian/app/exam/entry.tsx" />)
