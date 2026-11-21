import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'

// The public campaign listing (phase 7). Until campaigns exist, the site's name and the way in.
export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Belum ada kampanye yang dibuka.</p>
      <a class="button" href={ADMIN_HOME}>Masuk</a>
    </main>
  </PublicLayout>
)
