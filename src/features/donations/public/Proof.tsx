/** @jsxImportSource hono/jsx */
// The social-proof card (INVENTORY 13.5, PLAN phase 8 item 3): real paid donations, never invented ones. The server
// sends the gifts it read from the public query and the institution's timing; the client entry (public/proof-card.ts)
// decides when to show each one. Nothing is rendered when the page has no confirmed gift or the institution turned
// proof off, so a new site never shows an empty box.
import { Script } from 'vite-ssr-components/hono'
import type { EffectiveProof, PublicDonation } from '@/features/donations/contract'
import { displayAmount, parseAmount } from '@/features/donations/money'

export function ProofWidget({ proof, donations }: { proof: EffectiveProof; donations: PublicDonation[] }) {
  if (!proof.enabled || donations.length === 0) return null
  const config = JSON.stringify({
    style: proof.style,
    position: proof.position,
    delay: proof.delay,
    interval: proof.interval,
    text: proof.text,
    items: donations.map(donation => ({
      name: donation.name, amount: displayAmount((parseAmount(donation.amount, donation.currency) ?? 0n), donation.currency), currency: donation.currency,
      campaign: donation.campaignTitle, slug: donation.campaignSlug, paidAt: donation.paidAt,
    })),
  }).replace(/</g, '\\u003c')
  return <>
    <div class="proof" id="proof" aria-live="polite" aria-atomic="true" data-proof={proof.style} hidden></div>
    <script id="proof-config" type="application/json" dangerouslySetInnerHTML={{ __html: config }} />
    <Script src="/src/features/donations/public/proof-card.ts" />
  </>
}
