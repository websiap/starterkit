import type { Handler } from 'hono'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Akses Google Sheets melalui API.</p>
      <a class="button" href="/app">Buka aplikasi</a>
    </main>
  </PublicLayout>
)
