import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { storePage } from '@/features/shopkit/site/Document'

/**
 * Where the invoice page goes once, when the order counts as a purchase: the tags may run here, since nothing on the page
 * or in its address says whose order it was. `site/tracking.ts` shows the way back.
 */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Terima kasih', path: '/terima-kasih', tags: true, noindex: true }, <div class="mx-auto max-w-md space-y-4 py-16 text-center">
  <h1 class="text-2xl font-semibold tracking-tight">Terima kasih!</h1>
  <p class="text-muted-foreground">Pesananmu sudah kami terima. Status dan rinciannya ada di halaman pesananmu.</p>
  <div class="flex flex-col items-center gap-3">
    <button type="button" id="shopkit-thanks-back" hidden class="h-11 rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground [&[hidden]]:hidden">Kembali ke pesanan</button>
    <a href="/produk" class="text-sm text-primary hover:underline">Lanjut belanja</a>
  </div>
</div>)
