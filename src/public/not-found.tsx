import type { NotFoundHandler } from 'hono'
import type { Env } from '@/server/types'
import { NotFound } from '@/public/NotFound'
import { t } from '@/locale'

export const GET: NotFoundHandler<Env> = (c) => {
  if (c.req.path === '/api' || c.req.path.startsWith('/api/')) return c.json({ error: t('Tidak ditemukan.') }, 404)
  c.status(404)
  c.set('pageTitle', undefined) // a title set for what turned out to be missing must not show
  return c.render(<NotFound />)
}
