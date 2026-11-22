import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { UpdatesFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The update list fragment (INVENTORY 13.3 "info/update list"): the campaign's latest news, sanitized at save.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={`Kabar ${campaign.title}`}><UpdatesFragment campaign={campaign} /></EmbedPage>)
}
