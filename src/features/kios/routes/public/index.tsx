import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

// The storefront's home page. Blocks, tabs, and the server cache arrive with the storefront step of phase 1.
export const GET: Handler<Env> = async (c) => {
  const profile = await database(c.env).kiosGetProfile()
  return c.render(
    <PublicLayout>
      <main class="hero">
        <h1>{profile.name || siteTitle(c.get('publicSettings'))}</h1>
        {profile.about && <p>{profile.about}</p>}
      </main>
    </PublicLayout>
  )
}
