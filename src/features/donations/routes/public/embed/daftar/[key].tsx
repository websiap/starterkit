import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EmbedPage, missingEmbed } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { CampaignList } from '@/features/donations/public/Listing'
import { setPageHead } from '@/project/page-head'

// A stored listing definition as an embed (INVENTORY 13.1): its layout, its source (a category, or the team's own
// order) and its limits. Public and sessionless. The load-more step is a URL parameter, so the fragment keeps working
// inside an iframe without JavaScript.
const MAX_PAGE = 20

export const GET: Handler<Env> = async (c) => {
  const key = c.req.param('key') ?? ''
  const parsed = Number.parseInt(new URL(c.req.url).searchParams.get('lanjut') ?? '0', 10)
  const page = Number.isSafeInteger(parsed) ? Math.min(Math.max(parsed, 0), MAX_PAGE) : 0
  const listing = await database(c.env).donationsPublicListing(key, page)
  if (!listing) return missingEmbed(c, 'Daftar tidak ditemukan')
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  const more = listing.loadMore && listing.total > listing.campaigns.length
  c.header('Cache-Control', 'public, max-age=60')
  return c.render(<EmbedPage label={listing.name}>
    <CampaignList campaigns={listing.campaigns} style={listing.style} columns={listing.columns}
      mobileColumns={listing.mobileColumns} cta={listing.cta} />
    {more && <div class="beranda-more">
      <a class="button" href={`/embed/daftar/${encodeURIComponent(listing.key)}?lanjut=${listing.page + 1}`}
        target="_top">Muat lebih banyak</a>
    </div>}
  </EmbedPage>)
}
