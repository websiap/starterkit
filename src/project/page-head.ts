import type { Context } from 'hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

/** One public page's own `<head>`: set by its route, rendered by head.tsx. Only text any visitor may read. */
export type PageHead = {
  title: string
  description: string
  /** The page's path without a query; absent on the 404 page, which is kept out of search results. */
  path?: string
  /** Path or address of the share preview's picture. */
  image?: string
  /** Structured data for search engines. */
  jsonLd?: Record<string, unknown>
}

const heads = new WeakMap<Context<Env>, PageHead>()

/** Call right before `c.render`: the starter's renderer takes `<title>` from the site's title, so this request gets the page's. */
export function setPageHead(c: Context<Env>, head: PageHead) {
  const settings = c.get('publicSettings')
  heads.set(c, head)
  if (settings) c.set('publicSettings', { ...settings, 'site.title': head.title, 'brand.shortName': settings['brand.shortName'] || siteTitle(settings) })
}
export const pageHead = (c: Context<Env>): PageHead | null => heads.get(c) ?? null

/** The absolute address of `path` on the site this request came to. */
export const absoluteUrl = (c: Context<Env>, path: string) => new URL(path, c.req.url).href
