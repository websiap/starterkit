import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { denyFraming } from '@/features/donations/frame'
import { PUBLIC_DONATIONS_CACHE_CONTROL } from '@/features/donations/cache'
import { campaignPath } from '@/features/donations/contract'
import { CampaignList, FeaturedStrip } from '@/features/donations/public/Listing'
import { WhatsAppButton } from '@/features/donations/public/WhatsApp'
import { helpLine } from '@/features/donations/public/help-line'
import { absoluteUrl, setPageHead } from '@/project/page-head'

// The public campaign listing (the prototype's `pub-beranda.html`): the institution's name over the running
// campaigns — published, listed, in a public category only. Search, the category tabs, the layout ("gaya") and "Muat
// lebih banyak" work as URL parameters, so the page also works without JavaScript.

/** How many cards the page shows before "Muat lebih banyak" appends another page's worth. */
const PAGE = 12

export const GET: Handler<Env> = async (c) => {
  denyFraming(c)
  c.header('Cache-Control', PUBLIC_DONATIONS_CACHE_CONTROL)
  const all = await database(c.env).donationsPublicList()
  const query = new URL(c.req.url).searchParams
  const q = (query.get('q') ?? '').trim().slice(0, 60).toLowerCase()
  const category = query.get('kategori') ?? ''
  const extra = Math.min(Number.parseInt(query.get('lanjut') ?? '0', 10) || 0, 100)

  // The tabs follow the team's category order, not the newest campaign's.
  const categories = [...new Map(all
    .map(card => ({ slug: card.categorySlug, name: card.category, position: card.categoryPosition }))
    .sort((a, b) => a.position - b.position)
    .map(card => [card.slug, card.name] as const)).entries()]
  const matching = all.filter(card =>
    (!category || card.categorySlug === category) && (!q || card.title.toLowerCase().includes(q)))
  // The "Pilihan" strip only greets the unfiltered first page; a search or a category goes straight to its results.
  const featured = !q && !category && extra === 0 ? all.filter(card => card.featured) : []
  const shown = matching.slice(0, PAGE * (1 + extra))
  const more = matching.length > shown.length
  // The zakat card links to the newest zakat campaign: its donation form is the calculator.
  const zakat = all.find(card => card.formType === 'zakat')

  const build = (over: Record<string, string | null>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ q: q || null, kategori: category || null, ...over })) {
      if (value) params.set(key, value)
    }
    const text = params.toString()
    return text ? `/?${text}` : '/'
  }

  // The listing's own head: a description of the site and its canonical address. A filtered view is not canonical:
  // it points at itself with its parameters, so a shared "kategori=santunan" link keeps meaning the same page.
  const where = new URL(c.req.url).search
  setPageHead(c, {
    description: `${siteTitle(c.get('publicSettings'))} — daftar kampanye yang sedang berjalan. Pilih kampanye, lihat perkembangannya, dan donasi langsung dari halaman kampanye.`,
    canonical: absoluteUrl(c, `/${where}`),
  })
  const help = helpLine(c)

  return c.render(
    <PublicLayout>
      <main class="beranda">
        <h1 class="sr-only">{siteTitle(c.get('publicSettings'))}</h1>
        <form class="beranda-search" method="get" action="/" role="search">
          {category && <input type="hidden" name="kategori" value={category} />}
          <svg class="beranda-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input class="beranda-search-input" type="search" name="q" value={q} placeholder="Cari kampanye kebaikan…" aria-label="Cari kampanye" maxLength={60} />
        </form>
        <FeaturedStrip campaigns={featured} />
        <section class="beranda-listing" aria-labelledby="beranda-listing-title">
          <h2 id="beranda-listing-title" class="beranda-listing-title">{q ? `Hasil pencarian “${q}”` : 'Kampanye berjalan'}</h2>
          {categories.length > 1 && <nav class="beranda-cats" aria-label="Kategori">
            <a class="beranda-cat" href={build({ kategori: null, lanjut: null })} aria-current={category ? undefined : 'true'}>Semua</a>
            {categories.map(([slug, name]) => <a class="beranda-cat" key={slug} href={build({ kategori: slug, lanjut: null })}
              aria-current={category === slug ? 'true' : undefined}>{name}</a>)}
          </nav>}
          <CampaignList campaigns={shown} />
          {more && <div class="beranda-more"><a class="button" href={build({ lanjut: String(extra + 1) })}>Muat lebih banyak</a></div>}
        </section>
        {zakat && <section class="beranda-zakat">
          <div>
            <h2>Ingin menghitung zakat?</h2>
            <p>Kalkulator zakat penghasilan, maal, dan pertanian. Hasilnya bisa langsung ditunaikan.</p>
          </div>
          <a class="button" href={campaignPath(zakat.slug)}>Hitung zakat</a>
        </section>}
      </main>
      <WhatsAppButton number={help.number} text={help.text} />
    </PublicLayout>
  )
}
