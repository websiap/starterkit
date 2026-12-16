import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PUBLIC_CACHE_CONTROL } from '../cache'
import { storefrontOf } from '../public-cache'
import { creatorName, NotFound, pagePath, StorefrontPage, storePage } from './Storefront'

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
