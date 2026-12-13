import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** Lupa Password: mails a link to set a new password. */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Lupa Password', path: '/akun/lupa-password', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Lupa Password</h1>
    <p class="text-sm text-muted-foreground">Kami kirim tautan untuk membuat password baru ke email kamu.</p>
  </div>
  <Island page="forgot"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
</div>, { data: {} })
