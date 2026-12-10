/** @jsxImportSource react */
import { Link, useParams } from 'react-router-dom'
import { Store } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Separator } from '@/ui/components/separator'
import NamedPanel from './catalog/NamedPanel'
import ProductsPanel from './catalog/ProductsPanel'

/** The shared catalog of a company: categories, modifiers, products. Company admins only (the server enforces it). */
export default function CompanyCatalog() {
  const { companyId } = useParams()
  const base = `/api/resto/companies/${companyId}`
  return <div className="space-y-8">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Katalog</h1><p className="text-sm text-muted-foreground">Dipakai bersama oleh semua outlet. Form produk mengatur harga dan dapur sekaligus; harga khusus per outlet bisa diisi di sana.</p></div>
      <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/outlets`}><Store />Outlet</Link></Button>
    </div>
    <NamedPanel url={`${base}/categories`} listKey="categories" title="Kategori" description="Pengelompokan produk, misalnya Minuman atau Makanan." noun="kategori" /><Separator />
    <NamedPanel url={`${base}/modifiers`} listKey="modifiers" title="Pilihan tambahan" description="Tambahan atau pilihan untuk produk, misalnya Extra keju atau Level pedas. Harganya diatur di tiap outlet." noun="pilihan tambahan" /><Separator />
    <ProductsPanel base={base} />
  </div>
}
