import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { FormFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The short form fragment (INVENTORY 13.3 "short form"): the campaign's donation box on its own, for a page that
// wants the form without the story. The viewer's session decides the login-required prompt; the checkout re-checks it.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const campaign = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? await database(c.env).donationsPublicCampaign(slug) : null
  if (!campaign) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  const session = await database(c.env).authStatus(sessionToken(c))
  c.header('Cache-Control', 'no-store')
  return c.render(<EmbedPage label={`Formulir donasi ${campaign.title}`}>
    <FormFragment campaign={campaign} loggedIn={!!session.user} />
  </EmbedPage>)
}
