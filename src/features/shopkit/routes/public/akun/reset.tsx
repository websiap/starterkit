import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** The Lupa Password link's form (?token=). */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Buat Password Baru', path: '/akun/reset', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Buat Password Baru</h1>
    <p class="text-sm text-muted-foreground">Setelah disimpan, kamu langsung masuk.</p>
  </div>
  <Island page="reset"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
</div>, { data: {} })
