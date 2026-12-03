/** @jsxImportSource react */
import { Check, ChevronsUpDown, ExternalLink, Plus } from 'lucide-react'
import { Link, useLoaderData, useLocation } from 'react-router-dom'
import type { AuthUser } from '@/features/auth/contract'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { useCurrentProduct, useProducts } from './current-product'
import { useInboxCounts } from './live'
import { ProductMark } from './ProductMark'

const NEW_PRODUCT = '/admin/feedback/produk?baru=1'

/**
 * The product switcher in the top bar: every per-product page follows it (`?p=<slug>`, remembered per browser). It also
 * opens the current product's portal and, for admins, "Produk baru" (a page of `/admin`: a plain link from `/app`).
 */
export function ProductSwitcher() {
  const admin = (useLoaderData() as { user: AuthUser } | null)?.user.role === 'admin'
  const inAdmin = useLocation().pathname.startsWith('/admin')
  const { data: products } = useProducts()
  const { product, choose } = useCurrentProduct()
  const { data: counts } = useInboxCounts()
  if (!products?.length || !product) return null
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="outline" size="sm" className="max-w-56 gap-2" aria-label={`Produk: ${product.name}. Ganti produk`}>
        <ProductMark product={product} className="size-5" />
        <span className="truncate">{product.name}</span>
        <ChevronsUpDown className="size-4 opacity-60" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-60">
      <DropdownMenuLabel>Produk</DropdownMenuLabel>
      {products.map(item => <DropdownMenuItem key={item.id} onSelect={() => choose(item.slug)}>
        <ProductMark product={item} className="size-5" />
        <span className="flex-1 truncate">{item.name}</span>
        {counts?.products[item.id] ? <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${counts.products[item.id]} perlu dibalas`}>{counts.products[item.id]}</span> : null}
        {item.id === product.id && <Check className="size-4" aria-label="Dipilih" />}
      </DropdownMenuItem>)}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <a href={`/p/${product.slug}`} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /><span className="truncate">Buka portal {product.name}</span></a>
      </DropdownMenuItem>
      {admin && <DropdownMenuItem asChild>
        {inAdmin ? <Link to={NEW_PRODUCT}><Plus className="size-4" />Produk baru</Link> : <a href={NEW_PRODUCT}><Plus className="size-4" />Produk baru</a>}
      </DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>
}
