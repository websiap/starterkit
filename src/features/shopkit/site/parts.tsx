// Server-rendered pieces of the storefront pages (Hono JSX).
import { PO_PHASE_LABELS, type PoPhase } from '../po'
import type { StoreBundleCard } from '../bundle'
import type { StoreCard } from '../picker'
import { priceRange, rupiah } from '../format'
import { Rating } from './reviews'
import { mediaUrl } from './Document'

export function ProductCard({ product }: { product: StoreCard }) {
  return <a href={`/produk/${product.slug}`} data-product={product.slug} class="group flex flex-col overflow-hidden rounded-xl border bg-card transition hover:shadow-md">
    <div class="relative aspect-square bg-muted">
      {product.image
        ? <img src={mediaUrl(product.image)} alt="" loading="lazy" class={`size-full object-cover transition group-hover:scale-[1.02] ${product.soldOut ? 'opacity-60' : ''}`} />
        : <div class="grid size-full place-items-center text-muted-foreground/50"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="size-10" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" /></svg></div>}
      {product.soldOut && <span class="absolute left-2 top-2 rounded-full bg-foreground/80 px-2 py-0.5 text-xs font-medium text-background">Habis</span>}
      {product.preorder && <span class="absolute bottom-2 left-2 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Pre Order</span>}
      {!product.soldOut && product.compareAt && product.priceMin && <span class="absolute left-2 top-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white">-{Math.round((1 - product.priceMin / product.compareAt) * 100)}%</span>}
    </div>
    <div class="flex flex-1 flex-col gap-1 p-3">
      <h3 class="line-clamp-2 text-sm leading-snug">{product.name}</h3>
      {product.rating && <Rating total={product.rating} class="text-xs" />}
      <p class="mt-auto font-semibold">{priceRange(product.priceMin, product.priceMax)}</p>
      {product.compareAt && <p class="text-xs text-muted-foreground line-through">{rupiah(product.compareAt)}</p>}
    </div>
  </a>
}

export const ProductGrid = ({ items }: { items: StoreCard[] }) =>
  <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{items.map((product) => <ProductCard product={product} />)}</div>

const bundlePrice = (b: StoreBundleCard) => b.priceType === 'flat' ? rupiah(b.priceValue) : b.priceType === 'cut' ? `Hemat ${rupiah(b.priceValue)}`
  : b.priceType === 'percent' ? `Hemat ${b.priceValue}%` : 'Pilih isi paketnya'

export const BundleGrid = ({ items }: { items: StoreBundleCard[] }) =>
  <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{items.map((b) => <a href={`/paket/${b.slug}`} class="group flex flex-col overflow-hidden rounded-xl border bg-card transition hover:shadow-md">
    <div class="relative aspect-square bg-muted">
      {b.image ? <img src={mediaUrl(b.image)} alt="" loading="lazy" class="size-full object-cover transition group-hover:scale-[1.02]" /> : <div class="grid size-full place-items-center text-sm text-muted-foreground">Paket</div>}
    </div>
    <div class="flex flex-1 flex-col gap-1 p-3"><h3 class="line-clamp-2 text-sm leading-snug">{b.name}</h3><p class="mt-auto font-semibold">{bundlePrice(b)}</p></div>
  </a>)}</div>

export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null
  const link = 'rounded-md border px-4 py-2 text-sm hover:bg-muted'
  return <nav aria-label="Halaman" class="flex items-center justify-center gap-3 pt-4">
    {page > 1 ? <a class={link} href={href(page - 1)} rel="prev">Sebelumnya</a> : <span class={`${link} pointer-events-none opacity-40`}>Sebelumnya</span>}
    <span class="text-sm text-muted-foreground">Halaman {page} dari {pages}</span>
    {page < pages ? <a class={link} href={href(page + 1)} rel="next">Berikutnya</a> : <span class={`${link} pointer-events-none opacity-40`}>Berikutnya</span>}
  </nav>
}

export function Chips({ items }: { items: { label: string; href: string; active: boolean }[] }) {
  return <div class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
    {items.map((item) => <a href={item.href} aria-current={item.active ? 'page' : undefined}
      class={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition ${item.active ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}>{item.label}</a>)}
  </div>
}

export const Empty = ({ title, text }: { title: string; text: string }) => <div class="rounded-xl border border-dashed py-16 text-center">
  <p class="font-medium">{title}</p><p class="mt-1 text-sm text-muted-foreground">{text}</p>
</div>

/** A PO List period's phase, in the partner's pages. */
export const PoTag = ({ phase }: { phase: PoPhase }) => <span class={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
  phase === 'open' || phase === 'payment' ? 'bg-primary/10 text-primary' : phase === 'cancelled' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>{PO_PHASE_LABELS[phase]}</span>
