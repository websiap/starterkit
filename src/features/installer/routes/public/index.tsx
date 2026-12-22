import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import { Landing } from '../../landing/Landing'
import { catalog } from '../../releases'

// `/`: the landing page, with the published apps (`?tag=` or legacy `?kategori=` filters by tag). A signed-in visitor
// gets links into /app instead of signup.
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [{ user }, state] = await Promise.all([db.authStatus(sessionToken(c)), db.installerCatalogState(false)])
  const settings = c.get('publicSettings')
  const { releases, tags } = await catalog(c.env.RELEASES, state.apps, state.tags, work => c.executionCtx.waitUntil(work))
  const tag = c.req.query('tag') ?? c.req.query('kategori') ?? null
  return c.render(<Landing title={siteTitle(settings)} logo={brandOf(settings).logo?.light} apps={releases} tags={tags} tag={tag} signedIn={!!user} signupOpen={settings?.['auth.publicSignup'] === true} />)
}
