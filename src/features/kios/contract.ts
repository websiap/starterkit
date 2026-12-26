// Types, limits, and messages of the kios plugin, shared by routes, pages, and the Durable Object. Browser-safe.
import { plainText } from './description'
import type { SocialLink } from './profile'
import type { Theme } from './theme'
import type { ProductCard } from './product'
import type { ProductPage } from './products'
import type { Tracking } from './tracking'
import type { ShopState } from './order'
import type { ShownVoucher } from './voucher'

export const BLOCK_TYPES = ['image', 'text', 'link', 'video', 'social', 'product'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]
/** The block types whose data `readBlockData` reads; a product block is written by the product form (phase 3). */
export const BASIC_BLOCK_TYPES = ['image', 'text', 'link', 'video', 'social'] as const
export type BasicBlockType = (typeof BASIC_BLOCK_TYPES)[number]

export const LINK_LAYOUTS = ['default', 'besar'] as const
export type LinkLayout = (typeof LINK_LAYOUTS)[number]

export type ImageBlockData = { imageKey: string; title: string; url: string }
export type TextBlockData = { html: string; color: string; background: string }
export type LinkBlockData = { title: string; url: string; thumbnailKey: string; layout: LinkLayout }
export type VideoBlockData = { url: string; provider: 'youtube' | 'tiktok'; videoId: string }
export type SocialBlockData = Record<string, never>
export type BlockData = {
  image: ImageBlockData
  text: TextBlockData
  link: LinkBlockData
  video: VideoBlockData
  social: SocialBlockData
}

/** An image stored by the upload route, served at /media/:key. */
export const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png|gif)$/

export const LIMITS = { pageTitle: 40, slug: 40, title: 100, url: 2000, html: 50_000, pages: 10, imageBytes: 2 * 1024 * 1024 }

export const MESSAGES = {
  imageRequired: 'Gambar wajib diisi.',
  imageTooLarge: 'Gambar lebih besar dari 2 MB.',
  imageType: 'Gunakan gambar JPG, PNG, WebP, atau GIF.',
  imageMissing: 'Kirim gambar pada field file.',
  textRequired: 'Teks wajib diisi.',
  textTooLong: 'Teks maksimal 50.000 karakter.',
  titleRequired: 'Judul wajib diisi.',
  titleTooLong: 'Judul maksimal 100 karakter.',
  url: 'Alamat link harus diawali http:// atau https://.',
  video: 'Hanya link YouTube atau TikTok.',
  color: 'Warna harus berupa kode hex, misalnya #1f2a24.',
  layout: 'Tata letak tidak dikenal.',
  window: 'Waktu selesai harus setelah waktu mulai.',
  type: 'Jenis blok tidak dikenal.',
  pages: 'Maksimal 10 halaman.',
  pageTitleRequired: 'Judul halaman wajib diisi.',
  pageTitleTooLong: 'Judul halaman maksimal 40 karakter.',
  homeHidden: 'Beranda tidak bisa disembunyikan.',
  homeDeleted: 'Beranda tidak bisa dihapus.',
  order: 'Urutan blok tidak cocok. Muat ulang halaman.',
  samePage: 'Blok sudah ada di halaman ini.',
  productBlock: 'Blok produk diubah dari formulir produk.',
  productUnfinished: 'Tambahkan minimal satu file atau link sebelum menampilkan produk ini.',
} as const

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export type Page = { id: number; slug: string; title: string; position: number; visible: boolean; home: boolean }
export type Block = {
  id: number; pageId: number; type: BlockType; position: number; visible: boolean; highlight: boolean; wiggle: boolean
  showFrom: number | null; showUntil: number | null; data: Record<string, unknown>; productId: number | null
}
export type Profile = { name: string; about: string; avatarKey: string; bannerKey: string; social: SocialLink[]; theme: Theme }

/** What the editor at /admin/halaman reads. */
/** The editor's data; `products` names each product block's product (deleted products are left out; `unfinished`: imported, its form not saved yet); `zone`: the store's time zone. */
export type Editor = { pages: Page[]; blocks: Block[]; products: Record<number, { title: string; code: string; price: string; unfinished: boolean }>; zone: string }

/** A block's short name in lists; '' when it has none of its own (the pages show its type instead). */
export function blockName(type: BlockType, data: Record<string, unknown>, productTitle: string | null): string {
  const text = (k: string) => (typeof data[k] === 'string' ? data[k] as string : '')
  if (type === 'product') return productTitle ?? ''
  if (type === 'text') return plainText(text('html')).slice(0, 60)
  return text(type === 'video' ? 'url' : 'title')
}

/** A basic block as the editor sends it, after `readBlockData` and `readWindow` (the route runs them). */
export type BlockInput<T extends BasicBlockType = BasicBlockType> = {
  type: T; data: BlockData[T]; showFrom: number | null; showUntil: number | null
}

export type BlockAction =
  | { kind: 'toggle'; field: 'visible' | 'highlight' | 'wiggle' }
  | { kind: 'duplicate' }
  | { kind: 'move'; pageId: number }

/** A write's answer: the result, and the R2 keys of images nothing uses any more (the route deletes them). */
export type Written<T> = { ok: true; value: T; unusedKeys: string[] } | { ok: false; error: string }

/** The storefront's page: the profile, the visible pages for the tabs, and the page's visible blocks in order. */
export type Storefront = {
  profile: Profile
  pages: { slug: string; title: string; home: boolean }[]
  /** Null when the page asked for is missing or hidden: the storefront answers 404 in the creator's look. */
  page: { id: number; slug: string; title: string; home: boolean } | null
  /** Visible blocks; the show window is applied when rendering, since the data is cached. */
  blocks: Omit<Block, 'pageId' | 'position' | 'visible'>[]
  /** The products of the page's product blocks, by product id; a deleted product is missing and its block not shown. */
  products: Record<number, ProductCard>
  tracking: Tracking | null
}

/** A product page (`/p/:code`): null when the product is deleted, or its block or page hidden. */
/** `vouchers`: shown on the product page and checkout while `today` (store time zone, at render) is inside their days. */
export type ProductView = { profile: Profile; product: ProductPage | null; shop: ShopState; vouchers: ShownVoucher[]; zone: string; tracking: Tracking | null }
