import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'
import { THEME_COLORS, brandOf } from '@/features/brand/brand'
import type { Env } from '@/server/types'
import { absoluteUrl, pageHead } from './page-head'

// The public website (src/features/installer/landing/) has its own look: its stylesheet replaces the starter's public
// one on these paths. Every other page keeps the starter's.
const WEBSITE = /^\/(aplikasi(\/[^/]+(\/perubahan)?)?|kenapa-cloudflare|data-anda|panduan|biaya|tentang|privasi|ketentuan|akun-dihapus)?$/
export const starterStylesheet = (path: string) => !WEBSITE.test(path)

export default function Head() {
  const c = useRequestContext<Env>()
  const path = c.req.path
  const app = /^\/app(\/|$)/.test(path)
  const website = WEBSITE.test(path)
  const member = app || path === '/login' || path === '/signup'
  const fallback = !brandOf(c.get('publicSettings')).icon
  const icons = fallback && <>
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    {(app || website) && <>
      <link rel="icon" type="image/svg+xml" href="/brand/icon-websiap.svg" />
      <link rel="manifest" href="/websiap.webmanifest" />
    </>}
  </>
  if (website) {
    const head = pageHead(c)
    const url = head?.path !== undefined ? absoluteUrl(c, head.path) : null
    return <>
      {icons}
      {head && <meta name="description" content={head.description} />}
      {head && url && <>
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="WebSIAP" />
        <meta property="og:url" content={url} />
        <meta property="og:title" content={head.title} />
        <meta property="og:description" content={head.description} />
        <meta property="og:image" content={absoluteUrl(c, head.image ?? '/brand/icon-512.png')} />
        <meta name="twitter:card" content={head.image ? 'summary_large_image' : 'summary'} />
        {head.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(head.jsonLd).replace(/</g, '\\u003c') }} />}
      </>}
      {!url && <meta name="robots" content="noindex" />}
      {fallback && <meta name="theme-color" content="#DF4339" />}
      <Link href="/src/features/installer/landing/landing.css" rel="stylesheet" />
    </>
  }
  return <>
    {member && icons}
    {member && <Link href="/src/project/theme.css" rel="stylesheet" />}
    {fallback && (app || /^\/admin(\/|$)/.test(path)) && <>
      <meta name="theme-color" media="(prefers-color-scheme: light)" content={app ? '#f7f9fd' : THEME_COLORS.light} />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content={app ? '#101827' : THEME_COLORS.dark} />
    </>}
  </>
}
