import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { APP_NAME } from '@/app.config'
import { PublicLayout } from '@/public/layout'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">STARTER KIT</p>
      <h1>{APP_NAME}</h1>
      <p>Situs publik dirender di server. Area aplikasi dan admin memerlukan login.</p>
      <a class="button" href="/admin">Masuk</a>
    </main>
  </PublicLayout>
)
