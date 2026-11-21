import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { spaPage } from '@/server/spa'

// The signup form. The page always loads; the form says when signup is closed (`donations.signupOpen`).
export const GET: Handler<Env> = (c) => spaPage(c, <Script src="/src/features/donations/site/signup.tsx" />)
