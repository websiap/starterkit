import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { PublicLayout } from '@/public/layout'
import { campaignPath, showDeadline, type PublicCampaignCard } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'

// The public campaign listing (the prototype's `pub-beranda.html`): the institution's name over the running
// campaigns — published, listed, in a public categories only. Search, the category tabs and "Muat lebih banyak"
// work as URL parameters, so the page also works without JavaScript; the collected totals and the recent-donations
// section arrive with the donation phase, and the listing definitions with their own layouts and limits with the
// embeds (phase 8).

/** How many cards the page shows before "Muat lebih banyak" appends another page's worth. */
const PAGE = 12

/** The days still left before the deadline, for the card's "N hari lagi"; null once it has passed. */
const daysLeft = (deadline: string) => {
  const left = Math.ceil((Date.parse(`${deadline}T00:00:00Z`) - Date.now()) / 86_400_000)
  return left >= 0 ? left : null
}

/** The deadline note on a card: the days left, or the date itself once the deadline has passed. */
const deadlineNote = (deadline: string | null) => {
  if (!deadline) return 'Tanpa batas waktu'
  const left = daysLeft(deadline)
  if (left === null) return `Berakhir ${showDeadline(deadline)}`
  return left === 0 ? 'Berakhir hari ini' : `${left} hari lagi`
}

/** One campaign card: the cover, the category, the title and the (still empty) progress. */
function Card({ campaign }: { campaign: PublicCampaignCard }) {
  return <a class="campaign-card" href={campaignPath(campaign.slug)}>
    {campaign.cover
      ? <img class="campaign-card-cover" src={campaign.cover} alt={`Sampul ${campaign.title}`} loading="lazy" />
      : <div class="campaign-card-cover" aria-hidden="true"></div>}
    <div class="campaign-card-body">
      <p class="eyebrow">{campaign.category}</p>
      <h3>{campaign.title}</h3>
      <div class="campaign-card-progress">
        <div class="progress-bar" role="img" aria-label="Belum ada donasi yang masuk"><div class="progress-fill" style={`width:0%`}></div></div>
        <div class="campaign-card-amounts">
          <div>
            <p class="campaign-card-got">Rp 0</p>
            <p class="campaign-card-note">{campaign.target ? `dari ${displayAmount(BigInt(campaign.target), campaign.currency)}` : 'terkumpul'}</p>
          </div>
          <p class="campaign-card-note">{deadlineNote(campaign.deadline)}</p>
        </div>
      </div>
    </div>
  </a>
}

export const GET: Handler<Env> = async (c) => {
  const all = await database(c.env).donationsPublicList()
  const query = new URL(c.req.url).searchParams
  const q = (query.get('q') ?? '').trim().slice(0, 60).toLowerCase()
  const category = query.get('kategori') ?? ''
  const extra = Math.min(Number.parseInt(query.get('lanjut') ?? '0', 10) || 0, 100)

  const categories = [...new Map(all.map(card => [card.categorySlug, card.category])).entries()]
  const matching = all.filter(card =>
    (!category || card.categorySlug === category) && (!q || card.title.toLowerCase().includes(q)))
  const shown = matching.slice(0, PAGE * (1 + extra))
  const more = matching.length > shown.length
  // The zakat card links to the newest zakat campaign; the standalone calculator arrives with the embeds.
  const zakat = all.find(card => card.formType === 'zakat')

  const build = (over: Record<string, string | null>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ q: q || null, kategori: category || null, ...over })) {
      if (value) params.set(key, value)
    }
    const text = params.toString()
    return text ? `/?${text}` : '/'
  }

  return c.render(
    <PublicLayout>
      <main class="beranda">
        <section class="beranda-hero">
          <h1>{siteTitle(c.get('publicSettings'))}</h1>
        </section>
        <section class="beranda-listing">
          <div class="beranda-listing-head">
            <h2>Kampanye berjalan</h2>
            <form class="beranda-search" method="get" action="/" role="search">
              {category && <input type="hidden" name="kategori" value={category} />}
              <input class="beranda-search-input" type="search" name="q" value={q} placeholder="Cari kampanye…" aria-label="Cari kampanye" maxLength={60} />
            </form>
          </div>
          {categories.length > 1 && <nav class="beranda-cats" aria-label="Kategori">
            <a class="beranda-cat" href={build({ kategori: null, lanjut: null })} aria-current={category ? undefined : 'true'}>Semua</a>
            {categories.map(([slug, name]) => <a class="beranda-cat" key={slug} href={build({ kategori: slug, lanjut: null })}
              aria-current={category === slug ? 'true' : undefined}>{name}</a>)}
          </nav>}
          {shown.length > 0
            ? <div class="beranda-grid">{shown.map(card => <Card campaign={card} key={card.slug} />)}</div>
            : <div class="beranda-empty">
              <p class="beranda-empty-title">Tidak ada kampanye yang cocok</p>
              <p class="beranda-empty-note">Coba kategori lain atau kata kunci yang berbeda.</p>
            </div>}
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
    </PublicLayout>
  )
}
