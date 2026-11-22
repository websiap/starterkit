import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { TotalsFragment } from '@/features/donations/public/fragments'
import { yearOf } from '@/features/donations/embeds'
import { setPageHead } from '@/project/page-head'

// The yearly totals fragment (INVENTORY 13.3 `year`): every published campaign's confirmed money in one year, per
// currency. Anything that is not a four-digit year answers 404.
export const GET: Handler<Env> = async (c) => {
  const year = yearOf(c.req.param('year') ?? '')
  if (year === null) return missingEmbed(c)
  const totals = await database(c.env).donationsPublicTotals({ year })
  if (!totals) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'public, max-age=300')
  return c.render(<EmbedPage label={`Total donasi ${year}`}><TotalsFragment totals={totals} /></EmbedPage>)
}
