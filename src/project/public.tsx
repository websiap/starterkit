import type { Child } from 'hono/jsx'
import { useRequestContext } from 'hono/jsx-renderer'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { ADMIN_HOME } from '@/app.config'

/**
 * The frame of every server-rendered public page (PLAN phase 8 item 5). It reads the institution's own settings through
 * the public settings map, so a colour or a "didukung oleh" line is a setting, never a template edit:
 *
 * - the accent colour is a `data-accent` attribute; `public.css` maps it to `--accent`, so a page cannot inject CSS;
 * - "Didukung oleh" names the institution itself, not a vendor, and an empty site name hides it;
 * - the header keeps one quiet way in for staff, and the footer repeats the institution's name.
 */
const ACCENTS = ['green', 'blue', 'teal', 'amber'] as const

export function Layout({ children }: { children: Child }) {
  const settings = useRequestContext<Env>().get('publicSettings')
  const name = siteTitle(settings)
  const accent = String(settings?.['donations.themeColor'] ?? 'green')
  const poweredBy = settings?.['donations.poweredBy'] !== false
  return (
    <div class="public-shell" data-accent={ACCENTS.includes(accent as (typeof ACCENTS)[number]) ? accent : 'green'}>
      <header class="site-header">
        <a class="brand" href="/">{name}</a>
        <nav aria-label="Navigasi utama"><a class="admin-link" href={ADMIN_HOME}>Masuk</a></nav>
      </header>
      {children}
      <footer class="site-footer">
        <span>© {name}</span>
        {poweredBy && <span class="site-powered">Didukung oleh {name}</span>}
      </footer>
    </div>
  )
}
