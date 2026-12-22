import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

// Nothing here is public: the page names the site and leads to the login.
export const GET: Handler<Env> = c => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Tempat menyimpan tautan dan catatan. Masuk untuk menghubungkan aplikasi di HP Anda.</p>
      <a class="button" href="/app">Masuk</a>
    </main>
  </PublicLayout>
)
