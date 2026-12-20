import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">SOP &amp; ALUR KERJA TIM</p>
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Kelola SOP berversi, jalankan checklist dengan logika kondisional dan persetujuan berjenjang, serta pantau progres tim dalam satu ruang kerja.</p>
      <a class="button" href={ADMIN_HOME}>Masuk ke aplikasi</a>
    </main>
  </PublicLayout>
)
