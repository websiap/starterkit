import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { brandCss, pageTitle } from '@/features/infaq/brand'

// Sets the theme class before first paint so dark mode never flashes light. Keep the storage key in step with THEME_KEY in src/ui/theme.ts (not imported here: that file pulls in React).
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`

export const renderer = jsxRenderer(async ({ children }) => {
  const c = useRequestContext<Env>()
  const path = c.req.path
  // SPA areas and account screens use the Tailwind theme; public SSR pages use the plain stylesheet.
  const spa = /^\/(app|admin)(\/|$)/.test(path) || /^\/(login|setup|signup|password)$/.test(path)
  const infaq = path === '/' || path === '/links' || /^\/(l|status)\/[^/]+$/.test(path)
  const brand = c.get('infaqBrand')
  const css = brand ? brandCss(brand) : ''
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{brand ? pageTitle(brand) : siteTitle(c.get('publicSettings'))}</title>
        {brand && <>
          <meta name="description" content={brand.description} />
          <meta property="og:title" content={pageTitle(brand)} />
          <meta property="og:description" content={brand.description} />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content={brand.productName} />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="icon" href={brand.logoVersion === null ? '/favicon.ico' : brand.logoUrl} />
          <link rel="apple-touch-icon" href={brand.logoVersion === null ? '/apple-touch-icon.png' : brand.logoUrl} />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&display=swap" />
          {css && <style dangerouslySetInnerHTML={{ __html: css }} />}
        </>}
        {spa && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        <ViteClient />
        {infaq ? <Link href="/src/infaq.css" rel="stylesheet" /> : spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />}
      </head>
      <body>{children}</body>
    </html>
  )
})
