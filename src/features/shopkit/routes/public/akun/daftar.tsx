import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** Daftar: a new customer account, signed in at once. */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Daftar Akun', path: '/akun/daftar', noindex: true }, <div class="mx-auto max-w-md space-y-5">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold tracking-tight">Daftar Akun</h1>
    <p class="text-sm text-muted-foreground">Simpan alamat dan lihat semua pesananmu di satu tempat.</p>
  </div>
  <Island page="signup"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
</div>, { data: {} })
