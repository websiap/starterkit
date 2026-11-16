import type { FC } from 'hono/jsx'
import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

/**
 * The project's additions to <head> (src/project/head.tsx, only in a project): stylesheets, favicon, fonts, and the
 * `--spa-loading-*` colors of the loading screen in an inline <style>. Rendered after the starter's stylesheet, so its
 * rules win. Write each `<Link href="...">` literally there: vite-ssr-components finds stylesheets by scanning for them.
 */
type ProjectHead = FC<{ spa: boolean }>
const ProjectHead = Object.values(import.meta.glob<{ default: ProjectHead }>('/src/project/head.tsx', { eager: true }))[0]?.default

// Sets the theme class before first paint so dark mode never flashes light. Keep the storage key in step with THEME_KEY in src/ui/theme.ts (not imported here: that file pulls in React).
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`

export const renderer = jsxRenderer(({ children }) => {
  const c = useRequestContext<Env>()
  const path = c.req.path
  // SPA areas and account screens use the Tailwind theme; public SSR pages use the plain stylesheet.
  const spa = /^\/(app|admin)(\/|$)/.test(path) || /^\/(login|setup|signup|password)$/.test(path)
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{siteTitle(c.get('publicSettings'))}</title>
        {spa && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        <ViteClient />
        {spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />}
        {ProjectHead && <ProjectHead spa={spa} />}
      </head>
      <body>{children}</body>
    </html>
  )
})
