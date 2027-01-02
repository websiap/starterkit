// Ruang's public stylesheets (fonts, the journal layout, and the CMS template classes), after the starter's src/style.css,
// and what each public page tells search engines and link previews (docs/cms/SPEC.md §7.3). The SPAs keep the starter's
// theme.
import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'
import { pageHeadOf } from '@/features/cms/site/frame'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

/** Description, one address, and share tags of the page its route described; addresses use the request's origin. */
function PageTags() {
  const c = useRequestContext<Env>()
  const settings = c.get('publicSettings')
  const head = pageHeadOf(c)
  const site = siteTitle(settings)
  const origin = new URL(c.req.url).origin
  const own = c.get('pageTitle')?.trim()
  const title = own ? `${own} · ${site}` : site
  const address = head ? origin + head.path + (head.page && head.page > 1 ? `?halaman=${head.page}` : '') : ''
  return <>
    <link rel="alternate" type="application/rss+xml" title={site} href={`${origin}/feed.xml`} />
    {head && <>
      {head.noindex && <meta name="robots" content="noindex" />}
      {head.description && <meta name="description" content={head.description} />}
      <link rel="canonical" href={address} />
      <meta property="og:site_name" content={site} />
      <meta property="og:title" content={title} />
      <meta property="og:url" content={address} />
      <meta property="og:type" content={head.article ? 'article' : 'website'} />
      {head.description && <meta property="og:description" content={head.description} />}
      {head.image && <meta property="og:image" content={origin + head.image} />}
      <meta name="twitter:card" content={head.image ? 'summary_large_image' : 'summary'} />
    </>}
  </>
}

export default function Head({ spa }: { spa: boolean }) {
  return spa ? null : <>
    <Link href="/src/project/theme.css" rel="stylesheet" /><Link href="/src/project/cms-templates.css" rel="stylesheet" />
    <PageTags />
  </>
}
