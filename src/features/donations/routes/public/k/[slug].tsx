import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { CampaignDetail } from '@/features/donations/public/CampaignDetail'
import { denyFraming } from '@/features/donations/frame'
import { PUBLIC_DONATIONS_CACHE_CONTROL } from '@/features/donations/cache'
import { WhatsAppButton } from '@/features/donations/public/WhatsApp'
import { helpLine } from '@/features/donations/public/help-line'
import { absoluteUrl, descriptionFrom, setPageHead } from '@/project/page-head'
import { siteTitle } from '@/features/site/title'

// The campaign's short link (INVENTORY 2.5): `/k/<slug>`, also through an old address kept as an alias. A draft or a
// campaign in review is not public; its preview needs an authorized session, which comes with the workspace.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')!
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60 ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return c.notFound()
  // The page takes money: it is never framed by another site.
  denyFraming(c)
  c.header('Cache-Control', PUBLIC_DONATIONS_CACHE_CONTROL)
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
  const help = helpLine(c)
  return c.render(<>
    <CampaignDetail
      campaign={campaign}
      url={url}
      donors={donors}
      turnstileSiteKey={String(c.get('publicSettings')?.['donations.turnstileSiteKey'] ?? '')}
    />
    <WhatsAppButton number={help.number} text={help.text} />
  </>)
}
