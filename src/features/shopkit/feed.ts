// The product feed for Google Merchant, which Meta's and TikTok's catalogs also read (SPEC, "Google Merchant"). Pure:
// which products are in it, their items, and the XML; and what an item costs, which the product page says the same way.
import type { PreOrder } from './contract'
import { stockOf, type Buyable } from './picker'
import { comboLabel, priceFor, type Combo, type Group } from './pricing'
import { itemId } from './tracking'
import { xml } from './xml'

/** The most items a feed holds (PLAN's log, 15i, has the measurements). */
export const FEED_LIMIT = 2000
const TITLE = 150
export const FEED_DESCRIPTION = 1000

/** Why a product is not in the feed; the first that holds. */
export const LEFT_OUT = {
  archived: 'Diarsipkan', hidden: 'Tersembunyi', link: 'Hanya lewat link', noindex: 'Disembunyikan dari mesin pencari', digital: 'Produk digital',
  price: 'Belum ada harga', image: 'Belum ada gambar', preorder: 'Pre Order tanpa tanggal mendatang', soldout: 'Stok habis dan disembunyikan toko', bundle: 'Paket',
} as const
export type LeftOut = keyof typeof LEFT_OUT

/** What Apps > Google Merchant shows. `products`: the first few of each reason. `more`: the limit cut some items off. */
export type FeedReport = { items: number; more: boolean; left: { reason: LeftOut; count: number; products: { code: string; name: string }[] }[] }
export type FeedSettings = { on: boolean; token: string; verification: string }

export function leftOut(p: { archived: boolean; visibility: string; seoHidden: boolean; digital: boolean; priceMax: number | null; hasImage: boolean; preorder: PreOrder | null; soldOut: boolean }, store: { today: string; hideSoldOut: boolean }): LeftOut | null {
  if (p.archived) return 'archived'
  if (p.visibility !== 'public') return p.visibility === 'link' ? 'link' : 'hidden'
  if (p.seoHidden) return 'noindex'
  if (p.digital) return 'digital'
  if (!p.priceMax) return 'price'
  if (!p.hasImage) return 'image'
  if (p.preorder && !(p.preorder.date && p.preorder.date > store.today)) return 'preorder'
  return p.soldOut && store.hideSoldOut ? 'soldout' : null
}

export type Offer = { price: number; compareAt: number | null; availability: 'in_stock' | 'out_of_stock' | 'preorder' }
/** What a buyer pays at least for this combination: its Jumlah Minimal at that quantity's price. Null when it has no price. */
export function offerOf(p: Pick<Buyable, 'priceRules' | 'stock' | 'trackStock' | 'allowBackorder'> & { minQty: number; preorder: PreOrder | null }, combo: Combo): Offer | null {
  const rule = priceFor(p.priceRules, combo, p.minQty)
  if (!rule?.price) return null
  const buyable = !p.trackStock || p.allowBackorder || stockOf(p, combo) >= p.minQty
  return {
    price: rule.price * p.minQty, compareAt: rule.compareAt !== null && rule.compareAt > rule.price ? rule.compareAt * p.minQty : null,
    availability: !buyable ? 'out_of_stock' : p.preorder ? 'preorder' : 'in_stock',
  }
}

/** The product page with this combination chosen; the notation of checkout links. */
export const comboPath = (slug: string, combo: Combo) => `/produk/${slug}${combo.length ? `?v=${combo.map((ref, group) => `${group}:${ref}`).join()}` : ''}`

/** Every combination, one at a time: a product may have far more than fit. */
export function* eachCombo(groups: Group[], chosen: Combo = []): Generator<Combo> {
  const group = groups[chosen.length]
  if (!group) yield chosen
  else for (const { ref } of group.options) yield* eachCombo(groups, [...chosen, ref])
}

export type FeedProduct = Omit<Buyable, 'resellerRules'> & { code: string; slug: string; name: string; minQty: number; preorder: PreOrder | null; images: string[]; category: string | null
  /** Plain text. */
  description: string }

// Characters XML 1.0 does not have, even escaped.
// eslint-disable-next-line no-control-regex
const text = (value: string) => xml(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''))

/** The product's items as XML, at most `room`; `more` when it had others. `zone`: the store's UTC offset, `+0700`. */
export function feedItems(p: FeedProduct, origin: string, zone: string, room: number): { items: string[]; more: boolean } {
  const tag = (name: string, value: string) => `<g:${name}>${value}</g:${name}>`
  const color = p.groups.findIndex((g) => /^warna$/i.test(g.name.trim())), size = p.groups.findIndex((g) => /^ukuran$/i.test(g.name.trim()))
  // The same for every combination, so made once.
  const [image, ...others] = p.images.map((key) => `${origin}/media/${key}`)
  const shared = tag('description', text(p.description.trim() || p.name)) + tag('image_link', image!) + others.map((url) => tag('additional_image_link', url)).join('')
    + (p.category ? tag('product_type', text(p.category)) : '') + tag('condition', 'new') + tag('identifier_exists', 'no') + (p.groups.length ? tag('item_group_id', p.code) : '')
  const items: string[] = []
  for (const combo of eachCombo(p.groups)) {
    const offer = offerOf(p, combo)
    if (!offer) continue
    if (items.length >= room) return { items, more: true }
    const label = combo.length ? ` · ${comboLabel(p.groups, combo)}` : ''
    const option = (group: number) => text(p.groups[group]!.options.find((o) => o.ref === combo[group])!.name)
    items.push('<item>' + tag('id', itemId(p.code, combo)) + tag('title', text((p.name.slice(0, Math.max(1, TITLE - label.length)) + label).slice(0, TITLE))) + tag('link', xml(origin + comboPath(p.slug, combo)))
      + tag('price', `${offer.compareAt ?? offer.price} IDR`) + (offer.compareAt === null ? '' : tag('sale_price', `${offer.price} IDR`))
      + tag('availability', offer.availability) + (offer.availability === 'preorder' && p.preorder?.date ? tag('availability_date', `${p.preorder.date}T00:00${zone}`) : '')
      + (color < 0 ? '' : tag('color', option(color))) + (size < 0 ? '' : tag('size', option(size))) + shared + '</item>')
  }
  return { items, more: false }
}

export const feedXml = (origin: string, title: string, items: string[]) => `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n<channel>\n`
  + `<title>${text(title)}</title><link>${origin}/</link><description>${text(`Produk ${title}`)}</description>\n${items.join('\n')}\n</channel>\n</rss>\n`

/** `Kode verifikasi Google`: the code alone, also from the whole `<meta>` tag that Google hands out. */
export const verificationCode = (value: string) => /content\s*=\s*["']([^"']*)["']/i.exec(value)?.[1]?.trim() ?? value.trim()
export const VERIFICATION = /^[A-Za-z0-9_=-]{10,100}$/
