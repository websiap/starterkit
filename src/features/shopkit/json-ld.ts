// Structured data (schema.org) for search engines. Pure. The numbers are the page's own.
import type { Offer } from './feed'
import type { ReviewTotal } from './review'

const AVAILABILITY = { in_stock: 'https://schema.org/InStock', out_of_stock: 'https://schema.org/OutOfStock', preorder: 'https://schema.org/PreOrder' } as const

/** `offer`: one combination is chosen, or there is only one. The same numbers as in the product feed. */
export function productJsonLd(pageUrl: string, p: { name: string; slug: string; images: string[]; min: number | null; max: number | null; offer?: Offer | null; rating: ReviewTotal | null }) {
  const at = (path: string) => new URL(path, pageUrl).toString()
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, url: at(`/produk/${p.slug}`),
    ...(p.images.length ? { image: p.images.map((key) => at(`/media/${key}`)) } : {}),
    ...(p.offer ? { offers: { '@type': 'Offer', priceCurrency: 'IDR', price: p.offer.price, availability: AVAILABILITY[p.offer.availability] } } : p.min === null ? {} : { offers: p.min === p.max ? { '@type': 'Offer', priceCurrency: 'IDR', price: p.min } : { '@type': 'AggregateOffer', priceCurrency: 'IDR', lowPrice: p.min, highPrice: p.max } }),
    ...(p.rating ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: (p.rating.sum / p.rating.count).toFixed(1), reviewCount: p.rating.count } } : {}),
  }
}
