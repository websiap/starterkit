import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PublicLayout } from '@/public/layout'
import { tokenHash } from '@/features/silsilah/share-token'
import { NameList, SharedFrame } from '@/features/silsilah/shared-view'

/** One person of a shared tree, with parents, partners, children, and siblings as links. */
export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token')
  const id = c.req.param('id')
  const hash = await tokenHash(token)
  const view = hash && id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? await database(c.env).silsilahSharedPerson(hash, id) : null
  if (!view || !token) return c.notFound()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  return c.render(
    <PublicLayout>
      <SharedFrame expiresAt={view.expiresAt} title={view.person.name}>
        {view.person.years ? <p>{view.person.years}</p> : null}
        <NameList label="Orang tua" people={view.parents} token={token} />
        <NameList label="Pasangan" people={view.partners} token={token} />
        <NameList label="Mantan pasangan" people={view.formerPartners} token={token} />
        <NameList label="Anak" people={view.children} token={token} />
        <NameList label="Saudara" people={view.siblings} token={token} />
        <p style="margin-top:1.5rem"><a href={`/s/${token}`}>← Semua orang</a></p>
      </SharedFrame>
    </PublicLayout>,
  )
}
