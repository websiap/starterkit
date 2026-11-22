import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage } from '@/features/donations/public/EmbedPage'
import { TotalsFragment } from '@/features/donations/public/fragments'
import { yearOf } from '@/features/donations/embeds'

// The yearly totals fragment (INVENTORY 13.3 `year`): every published campaign's confirmed money in one year, per
// currency. Anything that is not a four-digit year answers 404.
export const GET: Handler<Env> = async (c) => {
  const year = yearOf(c.req.param('year') ?? '')
  if (year === null) return c.notFound()
  const totals = await database(c.env).donationsPublicTotals({ year })
  if (!totals) return c.notFound()
  c.header('Cache-Control', 'public, max-age=300')
  return c.render(<EmbedPage label={`Total donasi ${year}`}><TotalsFragment totals={totals} /></EmbedPage>)
}
