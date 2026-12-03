import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'
import { database } from '@/server/db'
import { portalPath } from '@/features/feedback/portal/format'

/** The deploy's home: the public products, each linking to its portal; with only one product, its portal. */
export const GET: Handler<Env> = async (c) => {
  const products = await database(c.env).feedbackProductSummaries()
  if (products.length === 1) return c.redirect(portalPath(products[0]!.slug))
  return c.render(
    <PublicLayout>
      <main class="hero">
        <h1>{siteTitle(c.get('publicSettings'))}</h1>
        {products.length
          ? <ul>{products.map(product => <li><a href={portalPath(product.slug)}>{product.name}</a></li>)}</ul>
          : <p>Belum ada produk.</p>}
        <a class="button" href={ADMIN_HOME}>Masuk</a>
      </main>
    </PublicLayout>
  )
}
