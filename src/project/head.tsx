import { Link } from 'vite-ssr-components/hono'
import { useRequestContext } from 'hono/jsx-renderer'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { absoluteUrl, pageHead } from '@/project/page-head'

/**
 * The project's additions to <head> (src/renderer.tsx), on public pages: the blog's stylesheet, the per-page
 * description, canonical link, share preview and structured data a route sets through `src/project/page-head.ts`, and
 * the feed link. The SPAs keep the starter's theme. Pattern of usecase/donations `src/project/head.tsx`.
 */
export default function ProjectHead({ spa }: { spa: boolean }) {
  const c = useRequestContext<Env>()
  if (spa) return null
  const head = pageHead(c)
  const site = siteTitle(c.get('publicSettings'))
  const title = head?.title ? `${head.title} · ${site}` : site
  const description = !head?.noindex ? head?.description : undefined
  const image = head?.image
  return <>
    <Link href="/src/project/blog.css" rel="stylesheet" />
    <link rel="alternate" type="application/rss+xml" title={site} href={absoluteUrl(c, '/feed.xml')} />
    {head?.noindex && <meta name="robots" content="noindex, nofollow" />}
    {description && <meta name="description" content={description} />}
    {head?.canonical && <link rel="canonical" href={head.canonical} />}
    <meta property="og:site_name" content={site} />
    <meta property="og:title" content={title} />
    {head?.canonical && <meta property="og:url" content={head.canonical} />}
    <meta property="og:type" content={head?.type ?? 'website'} />
    {description && <meta property="og:description" content={description} />}
    {image && <meta property="og:image" content={image} />}
    <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'} />
    <meta name="twitter:title" content={title} />
    {description && <meta name="twitter:description" content={description} />}
    {image && <meta name="twitter:image" content={image} />}
    {/* The document title itself belongs to the starter's renderer; this keeps the tab and a bookmark right. */}
    {head?.title && <script dangerouslySetInnerHTML={{ __html: `document.title=${JSON.stringify(title).replace(/</g, '\\u003c')}` }} />}
    {head?.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(head.jsonLd).replace(/</g, '\\u003c') }} />}
  </>
}
