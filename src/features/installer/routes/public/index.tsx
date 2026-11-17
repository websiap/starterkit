import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { siteTitle } from '@/features/site/title'
import { Landing } from '../../landing/Landing'
import { catalog } from '../../releases'

// `/`: the landing page, with the published apps. A signed-in visitor gets links into /app instead of signup.
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [{ user }, apps] = await Promise.all([db.authStatus(sessionToken(c)), db.installerListApps()])
  const settings = c.get('publicSettings')
  return c.render(<Landing title={siteTitle(settings)} apps={await catalog(c.env.RELEASES, apps)} signedIn={!!user} signupOpen={settings?.['auth.publicSignup'] === true} />)
}
