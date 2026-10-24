import type { NotFoundHandler } from 'hono'
import type { Env } from '@/server/types'
import { PublicLayout } from '@/public/layout'

export const GET: NotFoundHandler<Env> = (c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ error: 'Tidak ditemukan.' }, 404)
  c.status(404)
  return c.render(<PublicLayout><main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman ini belum punya cerita.</h1><a class="button" href="/">Kembali ke beranda</a></main></PublicLayout>)
}
