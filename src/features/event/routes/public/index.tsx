import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

// The organizer page. Upcoming and past events come in phase 2 (docs/event/PLAN.md).
export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Belum ada acara yang dibuka. Kunjungi lagi nanti.</p>
    </main>
  </PublicLayout>
)
