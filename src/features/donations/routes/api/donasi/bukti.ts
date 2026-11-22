import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The public recent-donations read behind the social-proof card (INVENTORY 13.5, PLAN phase 8 item 3). Public data
// only: a display name or "Hamba Allah", the principal, the campaign's title and slug, and when it was confirmed —
// never a contact, an invoice id or a capability token. Only paid, non-trashed gifts on published campaigns count, so
// a card can never claim a donation that did not happen.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const query = new URL(c.req.url).searchParams
  const requested = query.get('kampanye')
  const slug = (requested ?? '').trim()
  const limit = Number.parseInt(query.get('limit') ?? '12', 10)
  // A malformed campaign filter answers an empty list: it must never widen into "every campaign's gifts".
  const valid = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
  const donations = requested !== null && !valid ? [] : await database(c.env).donationsPublicDonations({
    slug: valid ? slug : null,
    limit: Number.isSafeInteger(limit) ? limit : 12,
  })
  c.header('Cache-Control', 'public, max-age=60')
  return c.json({ donations })
}
