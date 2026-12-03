import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import type { ProductSummary } from '@/features/feedback/contract'

const STORAGE_KEY = 'feedback:product'

/** The products staff work on (archived ones left out), for the switcher and every per-product page. */
export const useProducts = () => useQuery<ProductSummary[]>({ queryKey: ['/api/feedback/products'] })

/**
 * The product chosen in the switcher: `?p=<slug>` in the URL, else the one chosen last on this browser, else the
 * first. Undefined while loading, null when there is no product.
 */
export function useCurrentProduct(): { product: ProductSummary | null | undefined; choose: (slug: string) => void } {
  const { data: products } = useProducts()
  const [params, setParams] = useSearchParams()
  const wanted = params.get('p') ?? readStored()
  const product = products && (products.find(p => p.slug === wanted) ?? products[0] ?? null)
  function choose(slug: string) {
    try { localStorage.setItem(STORAGE_KEY, slug) } catch { /* private mode */ }
    setParams(current => { const next = new URLSearchParams(current); next.set('p', slug); return next })
  }
  return { product, choose }
}

function readStored(): string | null {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return null }
}

/** The product's logo URL (versioned, so cached for a year), or null. */
export const logoUrl = (product: Pick<ProductSummary, 'slug' | 'logo_version'>) =>
  product.logo_version === null ? null : `/p/${product.slug}/logo?v=${product.logo_version}`
