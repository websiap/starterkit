import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { CampaignFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The campaign card fragment (INVENTORY 13.4): one published campaign, as its public page would show it. A draft or a
// campaign in review answers 404 here exactly as it does at its short link.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={campaign.title}><CampaignFragment campaign={campaign} /></EmbedPage>)
}
