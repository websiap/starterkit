import type { Context } from 'hono'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { applyFilter } from './filters'
import type { Env } from './types'
import { t } from '@/locale'

// Sets the theme class before first paint so dark mode never flashes light. In the <head> of every SPA page
// (src/renderer.tsx). Keep the storage key in step with THEME_KEY in src/ui/theme.ts (not imported here: that file pulls in React).
export const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`
/** The script's source for a Content-Security-Policy without 'unsafe-inline' (filter `spa.headers`); tests/areas.test.ts keeps it in step. */
export const THEME_SCRIPT_HASH = "'sha256-N5qgnrX/vJm+xrqPrhqaNrli7Bkl6QRsXAEIH2WvTUE='"

// Loading indicator for the SPA shell, also used by the router's HydrateFallback (src/ui/Shell.tsx).
// Inline so it is styled before the external stylesheet arrives. Its colors are CSS variables with the starter's
// values as fallbacks: a project sets `--spa-loading-*` in an inline <style> from src/project/head.tsx.
// It fades in only after 400ms, so fast loads never show it.
const loadingCss = `body{margin:0;background:var(--spa-loading-bg,#fafbf9)}
.spa-loading{position:fixed;inset:0;display:grid;place-items:center;font:14px/1.4 system-ui,sans-serif;color:var(--spa-loading-text,#667361);opacity:0;animation:spa-loading-in .2s ease-out .4s forwards}
.spa-loading>span{display:inline-flex;align-items:center;gap:10px}
.spa-loading>span::before{content:'';width:16px;height:16px;border-radius:50%;border:2px solid var(--spa-loading-track,#e0e6dc);border-top-color:var(--spa-loading-accent,#296c4e);animation:spa-loading-spin .7s linear infinite}
html.dark body{background:var(--spa-loading-bg-dark,#121513)}
html.dark .spa-loading{color:var(--spa-loading-text-dark,#96a392)}
html.dark .spa-loading>span::before{border-color:var(--spa-loading-track-dark,#2c352f);border-top-color:var(--spa-loading-accent-dark,#5fb988)}
@keyframes spa-loading-in{to{opacity:1}}
@keyframes spa-loading-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spa-loading{animation-duration:1ms}.spa-loading>span::before{animation:none}}`

// The SPAs read the public settings from this tag instead of fetching them. `<` is escaped so a value can never close the tag.
const embeddedSettings = (c: Context<Env>) => JSON.stringify(c.get('publicSettings') ?? {}).replace(/</g, '\\u003c')

/**
 * Renders a page whose content is a client bundle: the loading indicator, the public settings, and `script`, with the
 * SPA's theme and stylesheet wherever its path is (a plugin's `/activate`, say). Write the script literally where you call this (`spaPage(c, <Script src="/src/features/x/entry.tsx" />)`):
 * vite-ssr-components finds client entries by scanning source files for `<Script src="...">`.
 */
export function spaPage(c: Context<Env>, script: JSX.Element) {
  for (const [name, value] of Object.entries(applyFilter('spa.headers', {}, c.req.path))) c.header(name, value)
  c.header('Cache-Control', 'no-store') // after the filter: the page holds settings and is never cached
  c.set('spa', true)
  return c.render(<>
    <style dangerouslySetInnerHTML={{ __html: loadingCss }} />
    <div id="spa-root"><div class="spa-loading" role="status"><span>{t('Memuat…')}</span></div></div>
    <script id="public-settings" type="application/json" dangerouslySetInnerHTML={{ __html: embeddedSettings(c) }} />
    <noscript>{t('Aktifkan JavaScript untuk melanjutkan.')}</noscript>
    {script}
  </>)
}
