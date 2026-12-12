// Mizwala's additions to <head>. On /tv: the marker the service worker (public/tv-sw.js) requires before it keeps the
// page for offline starts, dark loading colours, and no starter stylesheet (the TV has its own look).
import { useRequestContext } from 'hono/jsx-renderer'

/** What public/tv-sw.js looks for in the page before keeping it. */
export const TV_SHELL_MARKER = 'name="mizwala-shell" content="tv"'
const isTv = (path: string) => path === '/tv'

export const starterStylesheet = (path: string) => !isTv(path)

export default function Head() {
  if (!isTv(useRequestContext().req.path)) return null
  return <>
    <meta name="mizwala-shell" content="tv" />
    <style dangerouslySetInnerHTML={{ __html: ':root{--spa-loading-bg:#14201C;--spa-loading-text:#D9D2C1;--spa-loading-track:#2C3A35;--spa-loading-accent:#D4A64A}' }} />
  </>
}
