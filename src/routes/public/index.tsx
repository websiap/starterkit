import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { APP_NAME } from '@/app.config'
import { PublicLayout } from '@/public/layout'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">QRIS UNTUK WEBSITE ANDA</p>
      <h1>{APP_NAME}</h1>
      <p>Terima pembayaran QRIS lewat outlet GoBiz Anda sendiri. Website Anda membuat tagihan lewat API, pembeli scan dan bayar, lalu server Anda menerima callback saat pembayaran masuk. Uang langsung ke outlet Anda.</p>
      <div class="hero-actions"><a class="button" href="/app">Masuk ke dashboard</a><a class="button button-outline" href="/panduan">Baca panduan</a></div>
    </main>
  </PublicLayout>
)
