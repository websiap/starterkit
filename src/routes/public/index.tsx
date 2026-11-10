import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Catat pengeluaran bersama dalam satu buku rumah tangga. Masuk dengan akun yang dibuat oleh admin.</p>
      <a class="button" href="/login">Masuk</a>
    </main>
  </PublicLayout>
)
