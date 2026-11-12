import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

// Sets the theme class before first paint so dark mode never flashes light. Keep the storage key in step with THEME_KEY in src/ui/theme.ts (not imported here: that file pulls in React).
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`

export const renderer = jsxRenderer(({ children }) => {
  const c = useRequestContext<Env>()
  const path = c.req.path
  // SPA areas and account screens use the Tailwind theme; public SSR pages use the plain stylesheet.
  const spa = /^\/(app|admin)(\/|$)/.test(path) || /^\/(login|setup|password|activate)$/.test(path)
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <title>{siteTitle(c.get('publicSettings'))}</title>
        {spa && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        <ViteClient />
        {spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />}
      </head>
      <body>{children}</body>
    </html>
  )
})
