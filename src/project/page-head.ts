import type { Context } from 'hono'
import type { Env } from '@/server/types'

/**
 * The page's own `<head>` (title, description, canonical, Open Graph), set by a route and rendered by
 * `src/project/head.tsx`. The starter's renderer owns the base title, and a project branch may not edit it, so this
 * store keeps the additions beside it rather than replacing it: the route writes, the head reads, nothing is global.
 *
 * Never put a donor name, a prayer, an invoice number or a capability token here: these tags are public, indexed, and
 * copied into every share preview.
 */
export type PageHead = {
  /** The page's own title, after the site's name: "Bantu Korban Banjir · Yayasan Amal". */
  title?: string
  description?: string
  /** The absolute address of this page, as the canonical one: an alias answers with its own short link. */
  canonical?: string
  /** An absolute image address for the share preview (a campaign cover, normally). */
  image?: string
  type?: 'website' | 'article'
  /** Keep the page out of indexes and previews (a receipt, an invoice, an embed). */
  noindex?: boolean
  /** Structured data, as JSON, for search engines. Built from public fields only. */
  jsonLd?: Record<string, unknown>
}

// One request, one context: a WeakMap keeps the store request-scoped without a module-level variable that two
// concurrent requests could overwrite.
const heads = new WeakMap<Context<Env>, PageHead>()

export function setPageHead(c: Context<Env>, head: PageHead): void {
  heads.set(c, head)
}

export function pageHead(c: Context<Env>): PageHead | null {
  return heads.get(c) ?? null
}

/** The absolute address of a path on this request's origin, for a canonical link or a share preview. */
export function absoluteUrl(c: Context<Env>, path: string): string {
  const origin = new URL(c.req.url).origin
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`
}

/**
 * A description for a campaign: the story's opening words with the markup removed and the whitespace folded, cut at a
 * word boundary. It never names a donor; the story is the organisation's own text.
 */
export function descriptionFrom(html: string, fallback: string, limit = 160): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
  if (text === '') return fallback
  if (text.length <= limit) return text
  const cut = text.slice(0, limit)
  const at = cut.lastIndexOf(' ')
  return `${(at > limit * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`
}
