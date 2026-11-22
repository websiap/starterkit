import { Link } from 'vite-ssr-components/hono'
import { useRequestContext } from 'hono/jsx-renderer'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { pageHead } from '@/project/page-head'

/**
 * The project's additions to <head> (src/renderer.tsx): the public pages' own stylesheet, the per-page description,
 * canonical link and share preview that a route sets through `src/project/page-head.ts`, and the campaign's structured
 * data. Only public fields reach these tags — a donor's name, a prayer, an invoice and a token never do.
 */
export default function ProjectHead({ spa }: { spa: boolean }) {
  const c = useRequestContext<Env>()
  const head = pageHead(c)
  const site = siteTitle(c.get('publicSettings'))
  const title = head?.title ? `${head.title} · ${site}` : null
  const image = head?.image
  return <>
    {!spa && <Link href="/src/project/public.css" rel="stylesheet" />}
    {head?.noindex && <meta name="robots" content="noindex, nofollow" />}
    {!head?.noindex && head?.description && <meta name="description" content={head.description} />}
    {head?.canonical && <link rel="canonical" href={head.canonical} />}
    {title && <meta property="og:site_name" content={site} />}
    {head?.canonical && <meta property="og:url" content={head.canonical} />}
    {title && <meta property="og:title" content={title} />}
    {!head?.noindex && head?.description && <meta property="og:description" content={head.description} />}
    {head?.canonical && <meta property="og:type" content={head.type ?? 'website'} />}
    {image && <meta property="og:image" content={image} />}
    {image && <meta name="twitter:card" content="summary_large_image" />}
    {title && <meta name="twitter:title" content={title} />}
    {!head?.noindex && head?.description && <meta name="twitter:description" content={head.description} />}
    {image && <meta name="twitter:image" content={image} />}
    {/* The document title itself belongs to the starter's renderer; this keeps the tab and a bookmark right while the
        page's own title is the one a share preview and a crawler read. */}
    {title && <script dangerouslySetInnerHTML={{ __html: `document.title=${JSON.stringify(title).replace(/</g, '\\u003c')}` }} />}
    {head?.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(head.jsonLd).replace(/</g, '\\u003c') }} />}
  </>
}
