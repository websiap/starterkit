// The page's own `<head>` (title, description, canonical, Open Graph, JSON-LD), set by a route and rendered by
// src/project/head.tsx. Copied from usecase/donations: the starter's renderer owns the base title and a project may
// not edit it, so this request-scoped store keeps the additions beside it.
import type { Context } from 'hono'
import type { Env } from '@/server/types'

export type PageHead = {
  /** The page's own title, before the site's name: "Halo Dunia · Blog". */
  title?: string
  description?: string
  /** The absolute address of this page. */
  canonical?: string
  /** An absolute image address for the share preview (a post's cover). */
  image?: string
  type?: 'website' | 'article'
  /** Keep the page out of indexes and previews (the preview of a draft). */
  noindex?: boolean
  /** Structured data for search engines, built from public fields only. */
  jsonLd?: Record<string, unknown>
}

// One request, one context: a WeakMap keeps the store request-scoped.
const heads = new WeakMap<Context<Env>, PageHead>()

export function setPageHead(c: Context<Env>, head: PageHead): void {
  heads.set(c, head)
}

export function pageHead(c: Context<Env>): PageHead | null {
  return heads.get(c) ?? null
}

/** The absolute address of a path on this request's origin (SPEC §2: addresses use the request's origin). */
export function absoluteUrl(c: Context<Env>, path: string): string {
  return `${new URL(c.req.url).origin}${path.startsWith('/') ? path : `/${path}`}`
}
