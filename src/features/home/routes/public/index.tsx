import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">STARTER KIT</p>
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Situs publik dirender di server. Area aplikasi dan admin memerlukan login.</p>
      <a class="button" href={ADMIN_HOME}>Masuk</a>
    </main>
  </PublicLayout>
)
