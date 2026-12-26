import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'

// The landing page: the mailbox has nothing public to show, so it names itself and points to the login.
export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <h1>{siteTitle(c.get('publicSettings'))}</h1>
      <p>Kotak email bersama untuk domain ini. Semua orang yang punya akun membaca email yang sama.</p>
      <a class="button" href={ADMIN_HOME}>Masuk</a>
    </main>
  </PublicLayout>
)
