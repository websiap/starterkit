import type { NotFoundHandler } from 'hono'
import type { Env } from '@/server/types'
import { NotFound } from '@/public/NotFound'
import { database } from '@/server/db'
import { PageDetail } from '@/features/pages/public/PageDetail'

export const GET: NotFoundHandler<Env> = async (c) => {
  const path = c.req.path
  if (path === '/api' || path.startsWith('/api/')) return c.json({ error: 'Tidak ditemukan.' }, 404)
  if (path !== '/admin' && !path.startsWith('/admin/')) {
    const page = await database(c.env).findPublishedPage(path)
    if (page) return c.render(<PageDetail page={page} />)
  }
  c.status(404)
  return c.render(<NotFound />)
}
