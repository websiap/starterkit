import type { Child } from 'hono/jsx'
import { useRequestContext } from 'hono/jsx-renderer'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { ADMIN_HOME } from '@/app.config'
import { accentFor, accentStyle } from '@/features/donations/accent'

/**
 * The frame of every server-rendered public page (PLAN phase 8 item 5). It reads the institution's own settings through
 * the public settings map, so a colour or a "didukung oleh" line is a setting, never a template edit:
 *
 * - the accent colour becomes `--accent` (and readable text colours) on the shell, built only from a validated hex
 *   (`features/donations/accent.ts`), so a setting cannot inject CSS;
 * - "Didukung oleh" names the institution itself, not a vendor, and an empty site name hides it;
 * - the header keeps one quiet way in for staff, and the footer repeats the institution's name.
 */
export function Layout({ children }: { children: Child }) {
  const settings = useRequestContext<Env>().get('publicSettings')
  const name = siteTitle(settings)
  const accent = accentFor(settings?.['donations.themeColor'])
  const poweredBy = settings?.['donations.poweredBy'] !== false
  return (
    <div class="public-shell" style={accentStyle(accent)}>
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
