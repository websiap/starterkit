/** @jsxImportSource hono/jsx */
// The frame of every embedded fragment (PLAN phase 8 items 1–2): the fragment alone, no site header or footer, and
// the one-way height report the host page needs to size its iframe. The page never listens for a message: a foreign
// origin cannot steer an embed, and the only data crossing the boundary is the measured height.
import { Script } from 'vite-ssr-components/hono'
import type { Child } from 'hono/jsx'

export function EmbedPage({ children, label }: { children: Child; label: string }) {
  return <>
    <div class="embed-root" role="region" aria-label={label}>{children}</div>
    <Script src="/src/features/donations/public/embed.ts" />
  </>
}
