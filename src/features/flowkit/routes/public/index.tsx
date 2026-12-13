import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">OTOMASI ALUR KERJA</p>
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Rangkai webhook, jadwal otomatis, filter, formatter, delay, datastore, dan HTTP request langsung di Cloudflare Workers.</p>
      <a class="button" href="/app">Masuk ke Flowkit</a>
    </main>
  </PublicLayout>,
)
