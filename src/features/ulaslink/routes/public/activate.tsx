import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { spaPage } from '@/server/spa'

// Where an activation or reset link leads (/activate?token=...): the owner chooses a password. Like /login, nothing
// but setup is open before the first admin exists.
export const GET: Handler<Env> = async c => {
  if ((await database(c.env).authStatus(null)).setup) return c.redirect('/setup')
  return spaPage(c, <Script src="/src/features/ulaslink/activate.tsx" />)
}
