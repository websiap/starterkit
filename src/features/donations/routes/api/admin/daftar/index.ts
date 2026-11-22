import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { listingInput } from '@/features/donations/contract'

// The stored listing definitions behind the embeds (INVENTORY 13.1–13.2): list, create, duplicate.
export const GET: Handler<Env> = async (c) => {
  const listings = await database(c.env).donationsListings(c.get('user').id)
  if ('error' in listings) return c.json({ error: listings.error }, listings.status)
  return c.json({ listings })
}

// Creates a listing: the definition, plus `copyFrom` to duplicate an existing one.
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null) as { listing?: unknown; copyFrom?: unknown } | null
  const copyFrom = typeof body?.copyFrom === 'number' && Number.isSafeInteger(body.copyFrom) && body.copyFrom > 0 ? body.copyFrom : null
  if (copyFrom !== null) {
    const source = await database(c.env).donationsListing(c.get('user').id, copyFrom)
    if ('error' in source) return c.json({ error: source.error }, source.status)
    const listings = await database(c.env).donationsSaveListing(c.get('user').id, null, {
      name: `${source.name} (salinan)`.slice(0, 80), style: source.style, source: source.source, categoryId: source.categoryId,
      campaignIds: source.campaigns.map(campaign => campaign.id), initialLimit: source.initialLimit, loadMore: source.loadMore,
      columns: source.columns, mobileColumns: source.mobileColumns, cta: source.cta,
    }, null)
    if ('error' in listings) return c.json({ error: listings.error }, listings.status)
    return c.json({ listings })
  }
  const input = listingInput(body?.listing)
  if (!input) return c.json({ error: 'Input daftar tidak valid.' }, 400)
  const listings = await database(c.env).donationsSaveListing(c.get('user').id, null, input, null)
  if ('error' in listings) return c.json({ error: listings.error }, listings.status)
  return c.json({ listings })
}
