import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { cardShop } from '@/features/ulaslink/public/shops'

export const GET: Handler<Env> = (c) => {
  const base = new URL(c.req.url).origin
  const urls = ['/', '/faq', ...(cardShop(c.get('publicSettings')) ? ['/pesan'] : [])]

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n')}
</urlset>`

  return c.text(body, 200, {
    'Content-Type': 'application/xml; charset=utf-8',
  })
}
