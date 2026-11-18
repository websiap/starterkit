import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { spaPage } from '@/server/spa'

// Where an invitation link leads (/gabung/<token>): the person sets their name and password. Like /login, nothing but
// setup is open before the first account exists.
export const GET: Handler<Env> = async c => {
  if ((await database(c.env).authStatus(null)).setup) return c.redirect('/setup')
  c.header('Referrer-Policy', 'no-referrer')
  return spaPage(c, <Script src="/src/features/ruangtim/gabung.tsx" />)
}
