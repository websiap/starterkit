import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The staff donation queue (DESIGN §4.5). `status` is `open` (still waiting, the default), or one exact status;
// `kampanye` narrows to one campaign and `q` searches invoice, name and WhatsApp number, both inside the caller's scope.
const STATUSES = ['open', 'pending', 'expired', 'paid', 'reversed'] as const

export const GET: Handler<Env> = async (c) => {
  const raw = c.req.query('status') ?? 'open'
  const status = (STATUSES as readonly string[]).includes(raw) ? raw as (typeof STATUSES)[number] : 'open'
  const campaignId = Number(c.req.query('kampanye') ?? '')
  const result = await database(c.env).donationsStaffDonations(c.get('user').id, status, {
    campaignId: Number.isSafeInteger(campaignId) && campaignId > 0 ? campaignId : null,
    search: c.req.query('q') ?? '',
  })
  if ('error' in result) return c.json({ error: result.error }, result.status)
  // The filter's options only when asked for (the page asks once, not on every tab or keystroke).
  const campaigns = c.req.query('opsi') === '1' ? await database(c.env).donationsStaffDonationCampaigns(c.get('user').id) : undefined
  return c.json({ donations: result, ...(campaigns ? { campaigns } : {}) })
}
