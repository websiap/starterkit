import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { CampaignDetail } from '@/features/donations/public/CampaignDetail'
import { denyFraming } from '@/features/donations/embed-headers'
import { ProofWidget } from '@/features/donations/public/Proof'
import { TrackingTags } from '@/features/donations/public/Tracking'
import { WhatsAppButton } from '@/features/donations/public/WhatsApp'
import { helpLine } from '@/features/donations/public/help-line'
import { absoluteUrl, descriptionFrom, setPageHead } from '@/project/page-head'
import { siteTitle } from '@/features/site/title'

// The campaign's short link (INVENTORY 2.5): `/k/<slug>`, also through an old address kept as an alias. A draft or a
// campaign in review is not public; its preview needs an authorized session, which comes with the workspace. The
// viewer's session decides the donation box's login-required prompt (the checkout re-checks it server-side).
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60 ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return c.notFound()
  // The page takes money and shows a session-aware box: it is never framed by another site.
  denyFraming(c)
  const session = await database(c.env).authStatus(sessionToken(c))
  const donors = await database(c.env).donationsPublicDonations({ slug: campaign.slug, limit: 20 })
  // The page's own head (PLAN phase 8 item 3): its title, a description taken from the organisation's story, the
  // canonical short link, the cover as the share image, and structured data. Public fields only — a donor's name, a
  // prayer, an invoice and a token never leave the page's body.
  const url = absoluteUrl(c, `/k/${campaign.slug}`)
  const description = descriptionFrom(campaign.story, `${campaign.title} — ${campaign.category}. Donasi untuk ${campaign.title}.`)
  setPageHead(c, {
    title: campaign.title,
    description,
    canonical: url,
    image: campaign.cover ? absoluteUrl(c, campaign.cover) : undefined,
    type: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: campaign.title,
      url,
      description,
      ...(campaign.cover ? { image: absoluteUrl(c, campaign.cover) } : {}),
      isPartOf: { '@type': 'WebSite', name: siteTitle(c.get('publicSettings')), url: absoluteUrl(c, '/') },
    },
  })
  // Social proof on a campaign page speaks about this campaign only: another campaign's gift would be noise here, and
  // the page already read its newest gifts for the donor panel.
  const proof = campaign.proof.enabled ? donors.slice(0, 12) : []
  const help = helpLine(c)
  // Optional tags (phase 8 item 4): this campaign's override of the institution's ids, loaded by the client only after
  // the visitor agrees. The invoice and receipt pages never include them.
  const tracking = await database(c.env).donationsPublicTracking(campaign.slug)
  return c.render(<>
    <CampaignDetail
      campaign={campaign}
      loggedIn={!!session.user}
      donors={donors}
      turnstileSiteKey={String(c.get('publicSettings')?.['donations.turnstileSiteKey'] ?? '')}
    />
    <ProofWidget proof={campaign.proof} donations={proof} />
    <WhatsAppButton number={help.number} text={help.text} />
    <TrackingTags tracking={tracking} campaign={{ slug: campaign.slug, title: campaign.title, currency: campaign.currency }} />
  </>)
}
