import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { CampaignDetail } from '@/features/donations/public/CampaignDetail'
import { denyFraming } from '@/features/donations/embed-headers'
import { ProofWidget } from '@/features/donations/public/Proof'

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
  // Social proof on a campaign page speaks about this campaign only: another campaign's gift would be noise here.
  const proof = campaign.proof.enabled ? await database(c.env).donationsPublicDonations({ slug: campaign.slug, limit: 12 }) : []
  return c.render(<>
    <CampaignDetail campaign={campaign} loggedIn={!!session.user} donors={donors} />
    <ProofWidget proof={campaign.proof} donations={proof} />
  </>)
}
