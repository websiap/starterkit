import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PUBLIC_CACHE_CONTROL } from '../cache'
import { blockShows } from '../blocks'
import { productViewOf, storefrontOf } from '../public-cache'
import { creatorName, NotFound, pagePath, productPath, ProductPageView, StorefrontPage, storePage } from './Storefront'

/** Renders the storefront's home page (`slug` null) or a tab, or its 404 page, in the creator's theme. */
export async function renderStorefront(c: Context<Env>, slug: string | null) {
  const data = await storefrontOf(slug, () => database(c.env).kiosStorefront(slug))
  const name = creatorName(data.profile, c)
  const theme = data.profile.theme
  const { page } = data
  if (!page) {
    c.status(404)
    return storePage(c, { title: 'Halaman tidak ditemukan', path: c.req.path, cacheControl: 'no-store', noindex: true, theme }, <NotFound data={data} name={name} />)
  }
  const title = page.home ? name : `${page.title} · ${name}`
  return storePage(c, { title, description: data.profile.about, path: pagePath(page), cacheControl: PUBLIC_CACHE_CONTROL, theme },
    <StorefrontPage data={{ ...data, page }} name={name} now={Date.now()} />)
}

/** A product page, or the storefront's 404 when the product is deleted, hidden, or outside its block's show window. */
export async function renderProduct(c: Context<Env>, code: string) {
  const data = await productViewOf(code, () => database(c.env).kiosProductView(code))
  const name = creatorName(data.profile, c)
  const theme = data.profile.theme
  const { product } = data
  if (!product || !blockShows({ visible: true, show_from: product.showFrom, show_until: product.showUntil }, Date.now())) {
    c.status(404)
    return storePage(c, { title: 'Halaman tidak ditemukan', path: c.req.path, cacheControl: 'no-store', noindex: true, theme },
      <NotFound data={{ profile: data.profile, pages: [], page: null, blocks: [], products: {} }} name={name} />)
  }
  return storePage(c, { title: `${product.title} · ${name}`, description: product.description, path: productPath(product.code), cacheControl: PUBLIC_CACHE_CONTROL, theme },
    <ProductPageView data={{ ...data, product }} name={name} />)
}
