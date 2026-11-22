import type { Handler } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { campaignPath } from '@/features/donations/contract'
import { EmbedPage } from '@/features/donations/public/EmbedPage'
import { allowFraming } from '@/features/donations/embed-headers'
import { setPageHead } from '@/project/page-head'

// The wealth calculator embed (INVENTORY 13.6): the zakat calculator on its own, for a page that is not a campaign.
// It computes with the same exact arithmetic the donation form charges by (form-meta's computeVariant) and points the
// visitor at the newest zakat campaign to give through; it never takes money itself.
export const GET: Handler<Env> = async (c) => {
  allowFraming(c)
  // A fragment is made for a frame, not for a search result: keep it out of indexes and share previews.
  setPageHead(c, { noindex: true })
  const cards = await database(c.env).donationsPublicList()
  const zakat = cards.find(card => card.formType === 'zakat') ?? null
  // Without a zakat campaign the calculator still works, in the institution's own default currency.
  // Without a zakat campaign the calculator still works, in the institution's own default currency.
  const currency = zakat?.currency ?? (await database(c.env).donationsPublicRegion()).defaultCurrency
  const config = JSON.stringify({ currency, target: zakat ? campaignPath(zakat.slug) : '' }).replace(/</g, '\\u003c')
  c.header('Cache-Control', 'public, max-age=300')
  return c.render(<EmbedPage label="Kalkulator zakat">
    <div class="calc" id="calc"><noscript>Aktifkan JavaScript untuk menghitung zakat.</noscript></div>
    <script id="calc-config" type="application/json" dangerouslySetInnerHTML={{ __html: config }} />
    <Script src="/src/features/donations/public/calculator.ts" />
  </EmbedPage>)
}
