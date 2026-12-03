import { useQuery } from '@tanstack/react-query'
import type { Product, ProductSummary } from '@/features/feedback/contract'

/** The products staff work on (archived ones left out): the product list, the workspace, and the Inbox. */
export const useProducts = () => useQuery<ProductSummary[]>({ queryKey: ['/api/feedback/products'] })

/** An admin's full product row as the summary the staff pages take. */
export const summaryOf = (product: Product): ProductSummary => ({ ...product, color: product.settings.color })

/** The product's workspace, opened on a section (`masukan` when none is given). */
export const workspacePath = (slug: string, section?: string) => `/app/produk/${slug}${section ? `/${section}` : ''}`

/** The product's logo URL (versioned, so cached for a year), or null. */
export const logoUrl = (product: Pick<ProductSummary, 'slug' | 'logo_version'>) =>
  product.logo_version === null ? null : `/p/${product.slug}/logo?v=${product.logo_version}`
