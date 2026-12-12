import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

// The storefront's home. Phase 4 replaces this with the store's sections.
export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Toko sedang disiapkan. Silakan kembali lagi nanti.</p>
    </main>
  </PublicLayout>
)
