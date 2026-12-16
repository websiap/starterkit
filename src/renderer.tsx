import type { FC } from 'hono/jsx'
import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { LANG } from '@/locale'

/**
 * The project's additions to <head> (src/project/head.tsx, only in a project): stylesheets, favicon, fonts, and the
 * `--spa-loading-*` colors of the loading screen in an inline <style>. Rendered after the starter's stylesheet, so its
 * rules win. Write each `<Link href="...">` literally there: vite-ssr-components finds stylesheets by scanning for them.
 * The file may also export `starterStylesheet(path)`: false leaves out the starter's stylesheet on that page (an area
 * with its own layout and look, `layout` in a client.ts), so only the project's apply.
 */
type ProjectHead = FC<{ spa: boolean }>
type ProjectHeadModule = { default: ProjectHead; starterStylesheet?: (path: string) => boolean }
const projectHead = Object.values(import.meta.glob<ProjectHeadModule>('/src/project/head.tsx', { eager: true }))[0]
const ProjectHead = projectHead?.default

// Sets the theme class before first paint so dark mode never flashes light. Keep the storage key in step with THEME_KEY in src/ui/theme.ts (not imported here: that file pulls in React).
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`

export const renderer = jsxRenderer(({ children }) => {
  const c = useRequestContext<Env>()
  const path = c.req.path
  // SPA areas, account screens, and other spaPage() pages use the Tailwind theme; public SSR pages use the plain stylesheet.
  const spa = c.get('spa') === true || /^\/(app|admin)(\/|$)/.test(path) || /^\/(login|setup|signup|password)$/.test(path)
  return (
    <html lang={LANG}>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <title>{siteTitle(c.get('publicSettings'))}</title>
        {spa && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        <ViteClient />
        {(projectHead?.starterStylesheet?.(path) ?? true) && (spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />)}
        <BrandHead settings={c.get('publicSettings')} />
        {ProjectHead && <ProjectHead spa={spa} />}
      </head>
      <body>{children}</body>
    </html>
  )
})
