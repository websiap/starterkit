import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { TotalsFragment } from '@/features/donations/public/fragments'
import { setPageHead } from '@/project/page-head'

// The totals fragment (INVENTORY 13.3): the confirmed money of one campaign, per currency, with `?tahun=` as the
// legacy `year` filter. An unknown or unpublished slug answers 404.
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const yearText = new URL(c.req.url).searchParams.get('tahun') ?? ''
  const year = /^\d{4}$/.test(yearText) && Number(yearText) >= 2000 && Number(yearText) <= 2999 ? Number(yearText) : null
  const totals = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? await database(c.env).donationsPublicTotals({ slug, year }) : null
  if (!totals) return missingEmbed(c)
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={`Total donasi ${totals.campaign?.title ?? ''}`}><TotalsFragment totals={totals} /></EmbedPage>)
}
