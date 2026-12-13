/** @jsxImportSource react */
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Store } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import NamedPanel from './catalog/NamedPanel'
import ProductsPanel from './catalog/ProductsPanel'

const CATALOG_TABS = ['products', 'categories', 'modifiers'] as const
type CatalogTab = (typeof CATALOG_TABS)[number]
const isCatalogTab = (value: string | null): value is CatalogTab => CATALOG_TABS.includes(value as CatalogTab)

/** The shared catalog of a company: products, categories, modifiers. Company admins only (the server enforces it). */
export default function CompanyCatalog() {
  const { companyId } = useParams()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: CatalogTab = isCatalogTab(raw) ? raw : 'products'
  const base = `/api/resto/companies/${companyId}`

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'products') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Katalog</h1><p className="text-sm text-muted-foreground">Dipakai bersama oleh semua outlet. Form produk mengatur harga dan dapur sekaligus; harga khusus per outlet bisa diisi di sana.</p></div>
      <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/outlets`}><Store />Outlet</Link></Button>
    </div>
    <Tabs value={tab} onValueChange={setTab} className="gap-6">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="products">Produk</TabsTrigger>
        <TabsTrigger value="categories">Kategori</TabsTrigger>
        <TabsTrigger value="modifiers">Pilihan tambahan</TabsTrigger>
      </TabsList>
      <TabsContent value="products">
        <ProductsPanel base={base} />
      </TabsContent>
      <TabsContent value="categories">
        <NamedPanel url={`${base}/categories`} listKey="categories" title="Kategori" description="Pengelompokan produk, misalnya Minuman atau Makanan." noun="kategori" />
      </TabsContent>
      <TabsContent value="modifiers">
        <NamedPanel url={`${base}/modifiers`} listKey="modifiers" title="Pilihan tambahan" description="Tambahan atau pilihan untuk produk, misalnya Extra keju atau Level pedas. Harganya diatur di tiap outlet." noun="pilihan tambahan" />
      </TabsContent>
    </Tabs>
  </div>
}
