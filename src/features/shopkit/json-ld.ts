// Structured data (schema.org) for search engines. Pure. The numbers are the page's own.
import type { ReviewTotal } from './review'

export function productJsonLd(pageUrl: string, p: { name: string; slug: string; images: string[]; min: number | null; max: number | null; rating: ReviewTotal | null }) {
  const at = (path: string) => new URL(path, pageUrl).toString()
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, url: at(`/produk/${p.slug}`),
    ...(p.images.length ? { image: p.images.map((key) => at(`/media/${key}`)) } : {}),
    ...(p.min === null ? {} : { offers: p.min === p.max ? { '@type': 'Offer', priceCurrency: 'IDR', price: p.min } : { '@type': 'AggregateOffer', priceCurrency: 'IDR', lowPrice: p.min, highPrice: p.max } }),
    ...(p.rating ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: (p.rating.sum / p.rating.count).toFixed(1), reviewCount: p.rating.count } } : {}),
  }
}
