import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">ASISTEN AI MULTIKANAL</p>
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>
        Chatbot AI customer service dan penjualan self-hosted untuk bisnis Anda di Telegram, WhatsApp Cloud API,
        dan GOWA — lengkap dengan kotak masuk tim dan basis pengetahuan sendiri.
      </p>
      <a class="button" href={ADMIN_HOME}>Masuk ke dasbor</a>
    </main>
  </PublicLayout>,
)
