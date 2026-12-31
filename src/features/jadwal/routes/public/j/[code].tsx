import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

// The page needs no settings, so a visit is one request to the database object, and that one answers from memory.
export const publicSettings = false

/** The published timetable for anyone with the link. The data is in the page itself; app/viewer/entry.tsx shows it. */
export const GET: Handler<Env> = async c => {
  const found = await database(c.env).jadwalShared(c.req.param('code') ?? '')
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  c.header('Referrer-Policy', 'no-referrer')
  if (!found) return c.notFound()
  c.set('spa', true)
  return c.render(<>
    <meta property="og:title" content={found.school ? `Jadwal ${found.school}` : 'Jadwal pelajaran'} />
    <div id="jadwal" />
    {/* `<` is escaped, so a name can never close the tag. */}
    <script id="jadwal-data" type="application/json" dangerouslySetInnerHTML={{ __html: (found.text ?? 'null').replace(/</g, '\\u003c') }} />
    <noscript>Aktifkan JavaScript untuk melihat jadwal.</noscript>
    <Script src="/src/features/jadwal/app/viewer/entry.tsx" />
  </>)
}
