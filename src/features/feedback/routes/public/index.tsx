import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { ADMIN_HOME } from '@/app.config'
import { database } from '@/server/db'

// Temporary until the portal (phase 1): the products this deploy serves. Phase 1 links each to its portal at /p/<slug>/
// and redirects when there is only one.
export const GET: Handler<Env> = async (c) => {
  const products = await database(c.env).feedbackProductSummaries()
  return c.render(
    <PublicLayout>
      <main class="hero">
        <h1>{siteTitle(c.get('publicSettings'))}</h1>
        {products.length
          ? <ul>{products.map(product => <li>{product.name}</li>)}</ul>
          : <p>Belum ada produk.</p>}
        <a class="button" href={ADMIN_HOME}>Masuk</a>
      </main>
    </PublicLayout>
  )
}
