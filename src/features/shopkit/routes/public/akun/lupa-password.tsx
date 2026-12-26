import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Lupa Password: mails a link to set a new password. A store that cannot send mail says so instead of showing the form. */
export const GET: Handler<Env> = async (c) => {
  const emailed = await database(c.env).shopkitSendsEmail('customer_reset')
  return storePage(c, { title: 'Lupa Password', path: '/akun/lupa-password', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Lupa Password</h1>
    <p class="text-sm text-muted-foreground">{emailed ? 'Kami kirim tautan untuk membuat password baru ke email kamu.' : 'Toko ini belum bisa mengirim email. Hubungi toko untuk membuat password baru.'}</p>
  </div>
  {emailed ? <Island page="forgot"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
    : <p class="text-sm"><a class="text-primary hover:underline" href="/akun/masuk">Kembali ke Masuk</a></p>}
</div>, { data: {} })
}
