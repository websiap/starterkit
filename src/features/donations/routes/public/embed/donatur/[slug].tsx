import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { DonorFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The donor list fragment (INVENTORY 13.3 "donor list"): the newest confirmed gifts of one campaign. Anonymous gifts
// stay anonymous here; a contact, a prayer author or an invoice id is never part of the answer.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) return missingEmbed(c)
  const campaign = await database(c.env).donationsPublicCampaign(slug)
  if (!campaign) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  const donations = await database(c.env).donationsPublicDonations({ slug, limit: 20 })
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={`Donatur ${campaign.title}`}><DonorFragment donations={donations} /></EmbedPage>)
}
