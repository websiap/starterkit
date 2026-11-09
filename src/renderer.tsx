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
  const kitchen = /^\/app(\/|$)/.test(path)
  const spa = /^\/admin(\/|$)/.test(path) || /^\/(login|setup|signup|password)$/.test(path)
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{siteTitle(c.get('publicSettings'))}</title>
        {spa && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        <ViteClient />
        {kitchen && <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
          <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
          <Link href="/src/features/meals/app/styles.css" rel="stylesheet" />
        </>}
        {!kitchen && (spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />)}
      </head>
      <body>{children}</body>
    </html>
  )
})
