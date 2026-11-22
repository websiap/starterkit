import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { ProgressFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The progress fragment (INVENTORY 13.3): collected, target, the bar and the donor count of one campaign.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={`Progres ${campaign.title}`}><ProgressFragment campaign={campaign} /></EmbedPage>)
}
