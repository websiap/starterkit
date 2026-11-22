/** @jsxImportSource hono/jsx */
// The frame of every embedded fragment (PLAN phase 8 items 1–2): the fragment alone, no site header or footer, and
// the one-way height report the host page needs to size its iframe. The page never listens for a message: a foreign
// origin cannot steer an embed, and the only data crossing the boundary is the measured height.
import { Script } from 'vite-ssr-components/hono'
import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import type { Env } from '@/server/types'
import { allowFraming } from '@/features/donations/embed-headers'

export function EmbedPage({ children, label }: { children: Child; label: string }) {
  return <>
    <div class="embed-root" role="region" aria-label={label}>{children}</div>
    <Script src="/src/features/donations/public/embed.ts" />
  </>
}

/**
 * An embed whose campaign is a draft, was deleted, or was never published here (PLAN phase 8 item 2: the render
 * endpoint knows the publication state). It answers 404 with a short fragment instead of the site's 404 page, so the
 * page that framed it shows a sane box; nothing private is revealed, and the answer is never cached — the campaign may
 * be published a minute later.
 */
export function missingEmbed(c: Context<Env>, label = 'Konten tidak tersedia') {
  allowFraming(c)
  c.header('Cache-Control', 'no-store')
  c.status(404)
  return c.render(<EmbedPage label={label}>
    <p class="campaign-empty">Konten ini belum tersedia. Kampanyenya mungkin belum diterbitkan.</p>
  </EmbedPage>)
}
