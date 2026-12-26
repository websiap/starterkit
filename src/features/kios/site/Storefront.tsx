import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { raw } from 'hono/html'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { blockShows } from '../blocks'
import { parseVideo, type Video } from '../video'
import { atMoment, countdownText, type RunningSale } from '../flash'
import type { ImageBlockData, LinkBlockData, Profile, ProductView, Storefront, TextBlockData, VideoBlockData } from '../contract'
import { priceText, rp, soldText, type ProductCard } from '../product'
import { SOCIAL_KINDS, socialHref } from '../profile'
import { initialsOf, themeClass, themeStyle, type Theme } from '../theme'
import type { TrackedView, Tracking } from '../tracking'
import { SocialIcon } from './icons'
import { BEACON, SEARCH } from './inline'
import { contentPolicy } from './policy'
import { Rating, ReviewItems } from './Reviews'
import { runningVouchers, voucherValue } from '../voucher'

/** JSON for a data `<script>`; `<` is escaped so a value can never close the tag. */
export const json = (value: unknown) => raw(JSON.stringify(value).replace(/</g, '\\u003c'))

export const mediaUrl = (key: string) => `/media/${key}`
export const pagePath = (page: { slug: string; home: boolean }) => (page.home ? '/' : `/h/${page.slug}`)

/** `script`: the page loads site/checkout.ts (checkout, order pages, Area Pembeli) or site/produk.ts (a product on flash sale). */
type Meta = { title: string; description?: string; path: string; cacheControl: string; noindex?: boolean; theme: Theme; script?: 'checkout' | 'product'
  /** The tags this page may run (SPEC 20): null for none. */
  tracking?: Tracking | null; view?: TrackedView
  /** The order page and Area Pembeli: their policy allows no other host, and their address stays out of referrers. */
  private?: boolean
}

/**
 * The document of every storefront page: its own small stylesheet (site/store.css), no app bundle, and the creator's
 * theme as CSS variables and a class on <html>. Write `<Link>` and `<Script>` literally: vite-ssr-components finds them
 * by scanning the source.
 */
export async function storePage(c: Context<Env>, meta: Meta, body: Child) {
  const settings = c.get('publicSettings')
  const url = new URL(meta.path, c.req.url).toString()
  const description = (meta.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const tracking = meta.private ? null : meta.tracking ?? null
  c.header('Cache-Control', meta.cacheControl)
  c.header('Content-Security-Policy', await contentPolicy(meta.private ? 'private' : 'public', tracking, import.meta.env.DEV))
  if (meta.private) c.header('Referrer-Policy', 'strict-origin')
  const page = <html lang="id" class={themeClass(meta.theme)} style={themeStyle(meta.theme)}>
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{meta.title}</title>
      {description && <meta name="description" content={description} />}
      {meta.noindex && <meta name="robots" content="noindex" />}
      <meta property="og:title" content={meta.title} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:type" content="website" />
      <meta property="og:url" content={url} />
      <meta property="og:site_name" content={siteTitle(settings)} />
      <link rel="canonical" href={url} />
      <BrandHead settings={settings} />
      <ViteClient />
      <Link href="/src/features/kios/site/store.css" rel="stylesheet" />
      {meta.script === 'checkout' && <Script src="/src/features/kios/site/checkout.ts" />}
      {meta.script === 'product' && <Script src="/src/features/kios/site/produk.ts" />}
      {tracking && <Script src="/src/features/kios/site/lacak.ts" />}
    </head>
    <body>
      <main class="k-main">{body}</main>
      {tracking && <>
        <footer class="k-privacy"><button type="button" class="k-link" id="k-privacy">Pengaturan privasi</button></footer>
        <script type="application/json" id="k-tracking">{json({ ...tracking, view: meta.view ?? null })}</script>
      </>}
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** The name shown for the creator: the profile's, or the site's title until one is saved. */
export const creatorName = (profile: Profile, c: Context<Env>) => profile.name || siteTitle(c.get('publicSettings'))


/** The profile's social links (edited on /admin/tampilan). */
function Social({ profile }: { profile: Profile }) {
  if (!profile.social.length) return null
  return <ul class="k-social" aria-label="Media sosial">
    {profile.social.map((s) => <li><a href={socialHref(s)} target={s.kind === 'email' ? undefined : '_blank'} rel="noopener" aria-label={SOCIAL_KINDS[s.kind]} title={SOCIAL_KINDS[s.kind]}><SocialIcon kind={s.kind} /></a></li>)}
  </ul>
}

function Header({ profile, name }: { profile: Profile; name: string }) {
  return <>
    {profile.bannerKey && <img class="k-banner" src={mediaUrl(profile.bannerKey)} alt="" />}
    <header class="k-head">
      {profile.avatarKey
        ? <img class="k-avatar" src={mediaUrl(profile.avatarKey)} alt={name} width="88" height="88" />
        : <div class="k-avatar" aria-hidden="true">{initialsOf(name)}</div>}
      <h1>{name}</h1>
      {profile.about && <p class="k-about">{profile.about}</p>}
      <Social profile={profile} />
    </header>
  </>
}

const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

export const productPath = (code: string) => `/p/${code}`

/** A product card with the price of the moment it is shown (`atMoment`). */
type CardNow = Omit<ProductCard, 'flash'> & { sale: RunningSale | null }
type ProductsNow = Record<number, CardNow>

/** The product page's and checkout's box of a running flash sale: the countdown (site/flash.ts) and the units left. */
export function FlashBox({ sale, now }: { sale: RunningSale; now: number }) {
  return <p class="k-flash" id="k-flash" data-ends={sale.endsAt}>
    <b>Flash Sale</b> <span>Berakhir dalam <span class="k-flash-left" data-left>{countdownText(sale.endsAt - now)}</span></span>
    {sale.left !== null && <span data-quota>Sisa {sale.left} dengan harga flash sale</span>}
  </p>
}

/** A product's price: the price (or pay-what-you-want), and the higher compare price struck through. */
function Price({ product }: { product: Pick<ProductCard, 'priceType' | 'price' | 'minPrice' | 'comparePrice'> }) {
  return <span class="k-price">{priceText(product)}{product.priceType === 'fixed' && product.comparePrice !== null && <s>{rp(product.comparePrice)}</s>}</span>
}

/** A product block in its layout (SPEC 7): default, grid (two per row), besar (large image), ringkas (a button). */
function ProductBlock({ product, effects }: { product: CardNow; effects: (base: string) => string }) {
  const soldOut = product.stock === 0
  const image = product.imageKey ? <img src={mediaUrl(product.imageKey)} alt="" loading="lazy" /> : <span class="k-noimage" aria-hidden="true" />
  const tag = product.sale && <span class="k-flash-tag">Flash Sale</span>
  const info = <span class="k-info"><b>{product.title}</b><Price product={product} />{product.reviews && <Rating total={product.reviews} />}{product.sold !== null && <span class="k-sold">{soldText(product.sold)}</span>}{tag}{soldOut && <span class="k-soldout">Stok habis</span>}</span>
  const attrs = { href: productPath(product.code), 'data-product': product.title.toLowerCase() }
  if (product.layout === 'ringkas') return <a class={effects('k-button k-ringkas')} {...attrs}><span>{product.title} {tag}</span><Price product={product} /></a>
  return <a class={effects(`k-product k-product-${product.layout}`)} {...attrs}>{image}{info}</a>
}

/** The embed of a video block and of a product's video; the page's policy allows these two hosts (policy.ts). */
function VideoFrame({ video, title, class: name }: { video: Video; title: string; class: string }) {
  const src = video.provider === 'youtube' ? `https://www.youtube-nocookie.com/embed/${video.videoId}` : `https://www.tiktok.com/embed/v2/${video.videoId}`
  return <div class={classes(name, video.provider === 'tiktok' && 'k-tiktok')}>
    <iframe src={src} title={title} loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen />
  </div>
}

/** A block, marked with its id for the click beacon. */
function Block(props: { block: Storefront['blocks'][number]; profile: Profile; products: ProductsNow }) {
  return <div class="k-block" data-block={props.block.id}><BlockBody {...props} /></div>
}

function BlockBody({ block, profile, products }: { block: Storefront['blocks'][number]; profile: Profile; products: ProductsNow }) {
  const effects = (base: string) => classes(base, block.highlight && 'k-highlight', block.wiggle && 'k-wiggle')
  switch (block.type) {
    case 'text': {
      const d = block.data as TextBlockData
      const style = [d.color && `color:${d.color}`, d.background && `background:${d.background}`].filter(Boolean).join(';')
      return <div class={effects('k-text')} style={style || undefined}>{raw(d.html)}</div>
    }
    case 'image': {
      const d = block.data as ImageBlockData
      const inner = <><img src={mediaUrl(d.imageKey)} alt={d.title} loading="lazy" />{d.title && <p>{d.title}</p>}</>
      return d.url ? <a class={effects('k-image')} href={d.url} target="_blank" rel="noopener">{inner}</a> : <div class={effects('k-image')}>{inner}</div>
    }
    case 'link': {
      const d = block.data as LinkBlockData
      const large = d.layout === 'besar' && d.thumbnailKey
      return <a class={effects(large ? 'k-button k-large' : 'k-button')} href={d.url} target="_blank" rel="noopener">
        {d.thumbnailKey && <img class={large ? 'k-cover' : 'k-thumb'} src={mediaUrl(d.thumbnailKey)} alt="" loading="lazy" />}
        <span>{d.title}</span>
      </a>
    }
    case 'video': {
      const d = block.data as VideoBlockData
      return <VideoFrame video={d} title="Video" class={effects('k-video')} />
    }
    case 'social':
      return <Social profile={profile} />
    case 'product': {
      const product = block.productId === null ? undefined : products[block.productId]
      return product ? <ProductBlock product={product} effects={effects} /> : null
    }
  }
}

/** Groups consecutive grid products, so they show two per row. */
function rows(blocks: Storefront['blocks'], products: ProductsNow) {
  const isGrid = (b: Storefront['blocks'][number]) => b.productId !== null && products[b.productId]?.layout === 'grid'
  const out: Storefront['blocks'][] = []
  for (const b of blocks) {
    const last = out.at(-1)
    if (isGrid(b) && last && isGrid(last[0])) last.push(b)
    else out.push([b])
  }
  return out
}


const Beacon = ({ kind, target }: { kind: 'page' | 'product'; target: number }) =>
  <script data-kind={kind} data-target={target} dangerouslySetInnerHTML={{ __html: BEACON }} />

/** A storefront page: header, tabs (when more than one page shows), and the blocks showing now. */
export function StorefrontPage({ data, name, now }: { data: Storefront & { page: NonNullable<Storefront['page']> }; name: string; now: number }) {
  const blocks = data.blocks.filter((b) => blockShows({ visible: true, show_from: b.showFrom, show_until: b.showUntil }, now))
  const products: ProductsNow = Object.fromEntries(Object.entries(data.products).map(([id, p]) => [id, atMoment(p, now)]))
  const hasProducts = blocks.some((b) => b.productId !== null && products[b.productId])
  return <>
    <Header profile={data.profile} name={name} />
    {data.pages.length > 1 && <nav class="k-tabs" aria-label="Halaman">
      {data.pages.map((p) => <a href={pagePath(p)} aria-current={p.slug === data.page.slug ? 'page' : undefined}>{p.title}</a>)}
    </nav>}
    {hasProducts && <div class="k-search" role="search"><label class="sr-only" for="k-search">Cari produk</label><input id="k-search" type="search" placeholder="Cari produk..." autocomplete="off" /></div>}
    <div class="k-blocks">
      {blocks.length ? rows(blocks, products).map((row) => row.length > 1 || (row[0].productId !== null && products[row[0].productId]?.layout === 'grid')
        ? <div class="k-grid">{row.map((b) => <Block block={b} profile={data.profile} products={products} />)}</div>
        : <Block block={row[0]} profile={data.profile} products={products} />) : <p class="k-empty">Belum ada isi di halaman ini.</p>}
      {hasProducts && <p id="k-none" class="k-empty" hidden>Produk tidak ditemukan.</p>}
    </div>
    {hasProducts && <script dangerouslySetInnerHTML={{ __html: SEARCH }} />}
    <Beacon kind="page" target={data.page.id} />
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}

export function NotFound({ profile, name }: { profile: Profile; name: string }) {
  return <><Header profile={profile} name={name} /><div class="k-notfound"><h1>Halaman tidak ditemukan</h1><p>Halaman ini tidak ada atau sedang disembunyikan.</p><a href="/">Ke beranda</a></div></>
}

/** A product page (`/p/:code`): image, title, price, stock, description, and the buy button (SPEC 7, 8). */
export function ProductPageView({ data, name, now }: { data: ProductView & { product: NonNullable<ProductView['product']> }; name: string; now: number }) {
  const { profile, shop } = data
  const product = atMoment(data.product, now)
  const soldOut = product.stock === 0
  const video = parseVideo(product.videoUrl)
  return <>
    <a class="k-back" href="/">
      {profile.avatarKey ? <img src={mediaUrl(profile.avatarKey)} alt="" /> : <span aria-hidden="true">{initialsOf(name)}</span>}{name}
    </a>
    <article class="k-detail">
      {product.imageKey && <img src={mediaUrl(product.imageKey)} alt={product.title} />}
      {video && <VideoFrame video={video} title={`Video ${product.title}`} class="k-video" />}
      <div class="k-detail-body">
        <h1>{product.title}</h1>
        <p class="k-detail-price"><Price product={product} /></p>
        {product.reviews && <p><a class="k-rating-link" href="#ulasan"><Rating total={product.reviews} /></a></p>}
        {product.sold !== null && <p class="k-sold">{soldText(product.sold)}</p>}
        {product.sale && <FlashBox sale={product.sale} now={now} />}
        {product.stock !== null && <p class={soldOut ? 'k-soldout' : 'k-stock'}>{soldOut ? 'Stok habis' : `Sisa ${product.stock}`}</p>}
        {!product.sale && !(product.priceType === 'fixed' && product.price === 0 && !product.addons.some((a) => a.price > 0)) && runningVouchers(data).map((v) =>
          <p class="k-voucher">Pakai voucher <b>{v.code}</b>: potongan {voucherValue(v)}{v.minTotal ? `, minimal belanja ${rp(v.minTotal)}` : ''}.</p>)}
        {product.description && <><h2>Deskripsi</h2><div class="k-text k-description">{raw(product.description)}</div></>}
      </div>
    </article>
    <div class="k-buy">
      {soldOut ? <p class="k-closed">Stok habis</p>
        : !shop.open ? <p class="k-closed">Toko belum menerima pesanan.</p>
        : <a class="k-cta" href={`${productPath(product.code)}/checkout`}>{product.buttonLabel}</a>}
    </div>
    {product.reviews && <section class="k-card k-review-card" id="ulasan">
      <h2>Ulasan pembeli</h2>
      <ReviewItems items={product.latest} zone={data.zone} />
      {product.reviews.count > product.latest.length && <a class="k-link" href={`${productPath(product.code)}/ulasan`}>Lihat semua ulasan</a>}
    </section>}
    <Beacon kind="product" target={product.id} />
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}
