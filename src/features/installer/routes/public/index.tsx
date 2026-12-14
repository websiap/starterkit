import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import { Landing } from '../../landing/Landing'
import { catalog } from '../../releases'
import { isAppCategory } from '../../contract'

// `/`: the landing page, with the published apps (`?kategori=` shows one category). A signed-in visitor gets links into
// /app instead of signup.
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [{ user }, apps] = await Promise.all([db.authStatus(sessionToken(c)), db.installerListApps()])
  const settings = c.get('publicSettings')
  const category = c.req.query('kategori')
  return c.render(<Landing title={siteTitle(settings)} logo={brandOf(settings).logo?.light} apps={await catalog(c.env.RELEASES, apps)} category={isAppCategory(category) ? category : null} signedIn={!!user} signupOpen={settings?.['auth.publicSignup'] === true} />)
}
