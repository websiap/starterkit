/** @jsxImportSource react */
import type { ProductSummary } from '@/features/feedback/contract'
import { cn } from '@/ui/utils'
import { logoUrl } from './current-product'

/** A product's logo, or its first letter on its colour. */
export function ProductMark({ product, className }: { product: Pick<ProductSummary, 'slug' | 'name' | 'logo_version' | 'color'>; className?: string }) {
  const url = logoUrl(product)
  return url
    ? <img src={url} alt="" className={cn('size-6 shrink-0 rounded object-contain', className)} />
    : <span aria-hidden="true" className={cn('grid size-6 shrink-0 place-items-center rounded text-xs font-semibold text-white', className)} style={{ background: product.color }}>
        {product.name.charAt(0).toUpperCase()}
      </span>
}
