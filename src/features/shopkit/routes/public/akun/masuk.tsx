import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** Masuk for customers (email and password). */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Masuk', path: '/akun/masuk', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Masuk</h1>
    <p class="text-sm text-muted-foreground">Masuk untuk melihat pesanan dan memakai alamat tersimpan saat checkout.</p>
  </div>
  <Island page="login"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
</div>, { data: {} })
