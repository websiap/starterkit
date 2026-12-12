import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** Konfirmasi Pembayaran without the invoice link: finds the order, then opens its invoice page. */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Konfirmasi Pembayaran', path: '/konfirmasi', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Konfirmasi Pembayaran</h1>
    <p class="text-sm text-muted-foreground">Masukkan nomor pesanan dan email atau nomor telepon yang dipakai saat checkout.</p>
  </div>
  <Island page="lookup"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
</div>, { data: {} })
