/** @jsxImportSource hono/jsx */
// The optional tracking tags of a public page (INVENTORY 14.1–14.3, PLAN phase 8 item 4). The server decides which ids
// apply — the campaign's override of the institution's — and this renders only a configuration and the client entry that
// acts on it: no tag URL, no inline third-party code. A page with no tracking renders nothing at all, and the private
// pages (invoice, receipt, embeds of a private thing) never include this component.
import { Script } from 'vite-ssr-components/hono'
import type { PublicTracking } from '@/features/donations/tracking'

export function TrackingTags({ tracking, campaign }: {
  tracking: PublicTracking
  campaign: { slug: string; title: string; currency: string } | null
}) {
  if (!tracking.metaPixelId && !tracking.tiktokPixelId && !tracking.gtmId) return null
  const config = JSON.stringify({
    metaPixelId: tracking.metaPixelId,
    tiktokPixelId: tracking.tiktokPixelId,
    gtmId: tracking.gtmId,
    consentRequired: tracking.consentRequired,
    consentText: tracking.consentText,
    campaign,
  }).replace(/</g, '\\u003c')
  return <>
    <script id="tracking-config" type="application/json" dangerouslySetInnerHTML={{ __html: config }} />
    <Script src="/src/features/donations/public/tracking-tags.ts" />
  </>
}
