import { mediaUrl, type Offer, type PublicTag } from '../contract'
import { needsNoCard, oneLine, type PublicApp } from './apps'
import { appHref, AskLink, Glyph, Icon, type Site } from './ui'

// `/aplikasi`: every app an admin offers, filtered by the address (docs/installer/website/SPEC.md §3.8), and the card
// it shares with Beranda. Filters are links and one form, so nothing here needs a script.

export type Entry = { offer: Offer; app: PublicApp }

export const entriesOf = (offers: Offer[], apps: Map<string, PublicApp>): Entry[] => offers.map(offer => ({ offer, app: apps.get(offer.usecase)! }))

/** The tag that decides where an app belongs: the first one on it that is a filter. */
export const mainTag = ({ offer }: Entry, tags: PublicTag[]) => offer.tags.map(slug => tags.find(tag => tag.slug === slug && tag.pinned)).find(tag => tag !== undefined)

/** The picture on a card. A card with one is as tall as two without (`landing.css`, `.ada-gambar`). */
export const pictureOf = (app: PublicApp) => app.screenshot_key ?? app.screenshots.find(shot => shot.kind === 'laptop')?.key

export function AppCard({ offer, app }: Entry) {
  const picture = pictureOf(app)
  const text = oneLine(app.page, offer.description)
  return <li class={picture ? 'ada-gambar' : undefined}><a href={appHref(offer.usecase)}>
    {picture && <img src={mediaUrl(picture)} alt="" width="1200" height="750" loading="lazy" />}
    <span class="kartu-isi">
      <b><Icon icon={offer.icon} />{offer.title}</b>
      {text && <span>{text}</span>}
      {needsNoCard(offer) ? <small class="tanda tanda-bebas">Tanpa kartu</small> : <small class="tanda">Perlu metode pembayaran</small>}
    </span>
  </a></li>
}

export type Filters = { words: string; tag: string | null; free: boolean }
const SEARCH_LIMIT = 60

export function filtersOf(query: (name: string) => string | undefined, tags: PublicTag[]): Filters {
  return {
    words: (query('cari') ?? '').slice(0, SEARCH_LIMIT).replace(/\s+/g, ' ').trim(),
    tag: tags.find(tag => tag.pinned && tag.slug === query('kategori'))?.slug ?? null,
    free: query('kartu') === 'tanpa',
  }
}

export function filterApps(entries: Entry[], tags: PublicTag[], { words, tag, free }: Filters): Entry[] {
  const needles = words.toLowerCase().split(' ').filter(Boolean)
  return entries.filter(({ offer, app: { page } }) => {
    if (tag && !offer.tags.includes(tag) || free && !needsNoCard(offer)) return false
    if (!needles.length) return true
    const names = tags.filter(entry => offer.tags.includes(entry.slug)).map(entry => entry.name)
    const text = [offer.title, page.summary, page.tagline, offer.description, ...names].join('\n').toLowerCase()
    return needles.every(needle => text.includes(needle))
  })
}

function hrefOf({ words, tag, free }: Filters) {
  const query = new URLSearchParams({ ...(words && { cari: words }), ...(tag && { kategori: tag }), ...(free && { kartu: 'tanpa' }) }).toString()
  return query ? `/aplikasi?${query}` : '/aplikasi'
}

export function Apps({ site, entries, tags, filters }: { site: Site; entries: Entry[]; tags: PublicTag[]; filters: Filters }) {
  const found = filterApps(entries, tags, filters)
  const technical = (entry: Entry) => mainTag(entry, tags)?.technical === true
  const [main, tools] = [found.filter(entry => !technical(entry)), found.filter(technical)]
  const filtered = !!filters.words || filters.tag !== null || filters.free
  const chip = (label: string, next: Filters, on: boolean, icon?: string) =>
    <li><a href={hrefOf(next)} aria-current={on ? 'true' : undefined}>{icon && <Icon icon={icon} size={18} />}{label}</a></li>
  return <>
    <header class="judul judul-daftar">
      <h1>Semua aplikasi</h1>
      <p class="lede">Cari menurut kebutuhan Anda. Label “Tanpa kartu” berarti cukup akun Cloudflare gratis; untuk yang lain, misalnya yang menyimpan foto, Cloudflare meminta metode pembayaran.</p>
    </header>
    <section class="section daftar" aria-label="Daftar aplikasi">
      {entries.length > 0 && <>
        <form class="cari" action="/aplikasi" role="search">
          <label class="sr-only" for="cari">Cari aplikasi</label>
          <input id="cari" type="search" name="cari" value={filters.words} maxlength={SEARCH_LIMIT} placeholder="Misalnya: kasir, iuran, jadwal" enterkeyhint="search" />
          {filters.tag && <input type="hidden" name="kategori" value={filters.tag} />}
          {filters.free && <input type="hidden" name="kartu" value="tanpa" />}
          <button class="button" type="submit">Cari</button>
        </form>
        <nav aria-label="Saring aplikasi"><ul class="saringan">
          {chip('Semua', { ...filters, tag: null }, filters.tag === null)}
          {tags.filter(tag => tag.pinned).map(tag => chip(tag.name, { ...filters, tag: tag.slug }, filters.tag === tag.slug, tag.icon))}
          {entries.some(({ offer }) => !needsNoCard(offer)) && <li class="saringan-kartu"><a href={hrefOf({ ...filters, free: !filters.free })} aria-current={filters.free ? 'true' : undefined}>{filters.free && <Glyph name="check" size={18} />}Tanpa kartu</a></li>}
        </ul></nav>
        {found.length > 0 && <p class="jumlah">{filtered ? `${found.length} dari ${entries.length} aplikasi.` : `${entries.length} aplikasi.`}{filtered && <> <a href="/aplikasi">Lihat semua</a></>}</p>}
      </>}
      {main.length > 0 && <ul class="kartu">{main.map(entry => <AppCard {...entry} />)}</ul>}
      {tools.length > 0 && <div class="alat"><h2>Untuk yang paham teknis</h2><p>Alat untuk pengembang dan pengelola server.</p><ul class="kartu">{tools.map(entry => <AppCard {...entry} />)}</ul></div>}
      {!found.length && <div class="catatan kosong">
        <h2>{entries.length ? 'Belum ada aplikasi yang cocok.' : 'Belum ada aplikasi yang bisa dipasang saat ini.'}</h2>
        {entries.length > 0 && <>
          <p>Coba kata yang lebih umum, misalnya “kasir” atau “jadwal”, atau kurangi saringannya.</p>
          <p class="actions"><a class="button" href="/aplikasi">Lihat semua aplikasi</a><AskLink site={site} /></p>
        </>}
      </div>}
    </section>
  </>
}
