import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PublicLayout } from '@/public/layout'
import { tokenHash } from '@/features/silsilah/share-token'
import { NameLink, SharedFrame } from '@/features/silsilah/shared-view'

/** A shared tree: the names, searchable. The link is the credential, so the page is never cached, indexed, or leaked in a referrer. */
export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token')
  const hash = await tokenHash(token)
  const q = (c.req.query('q') ?? '').trim().slice(0, 80)
  const view = hash ? await database(c.env).silsilahSharedIndex(hash, q) : null
  if (!view || !token) return c.notFound()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  return c.render(
    <PublicLayout>
      <SharedFrame expiresAt={view.expiresAt} title={view.title}>
        <form method="get" style="margin:1rem 0">
          <input aria-label="Cari nama" name="q" placeholder="Cari nama…" style="padding:0.5rem;width:100%;max-width:20rem" type="search" value={q} />
          <button style="margin-left:0.5rem;padding:0.5rem 1rem" type="submit">Cari</button>
        </form>
        <p style="font-size:0.9rem;opacity:0.8">{view.total.toLocaleString('id-ID')} orang{view.total > view.people.length ? `, ${view.people.length} pertama ditampilkan` : ''}.</p>
        <ul style="padding-left:1.25rem">{view.people.map((person) => <li><NameLink person={person} token={token} /></li>)}</ul>
      </SharedFrame>
    </PublicLayout>,
  )
}
