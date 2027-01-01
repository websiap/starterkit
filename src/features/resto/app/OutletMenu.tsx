/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, Pencil, Plus, Search, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { queryClient, request } from '@/ui/shared'
import type { Category, MenuProduct, Modifier, OutletModifier, QuickItem, Station } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import NamedPanel from './catalog/NamedPanel'
import { ProductFormDialog } from './catalog/ProductFormDialog'
import { rupiah } from './format'
import { ResponsiveTable } from './MobileCards'
import MoneyInput from './MoneyInput'

const NONE = 'none', SKIP = 'skip', ALL = 'all'
type MenuTab = 'products' | 'modifiers' | 'categories'
type Dialog =
  | { kind: 'outlet-product'; product: MenuProduct }
  | { kind: 'company-product'; productId: number | null }
  | { kind: 'modifier-price'; modifier: OutletModifier }
  | { kind: 'modifier-create' }
  | { kind: 'modifier-rename'; modifier: OutletModifier }

/** A small starting menu for trying the cashier on an empty company; drinks served as poured skip the kitchen. */
export const SAMPLE_MENU: QuickItem[] = [
  { name: 'Nasi Goreng', category: 'Makanan', price: 20000, skipKitchen: false },
  { name: 'Mie Goreng', category: 'Makanan', price: 18000, skipKitchen: false },
  { name: 'Ayam Bakar', category: 'Makanan', price: 25000, skipKitchen: false },
  { name: 'Soto Ayam', category: 'Makanan', price: 18000, skipKitchen: false },
  { name: 'Pisang Goreng', category: 'Camilan', price: 12000, skipKitchen: false },
  { name: 'Es Teh', category: 'Minuman', price: 5000, skipKitchen: true },
  { name: 'Es Jeruk', category: 'Minuman', price: 7000, skipKitchen: true },
  { name: 'Kopi Susu', category: 'Minuman', price: 12000, skipKitchen: true },
  { name: 'Air Mineral', category: 'Minuman', price: 4000, skipKitchen: true },
]

/** Unified menu screen for an outlet: prices, 1-click stock toggles, search/filter, archive filter, modifiers, and categories. */
export default function OutletMenu() {
  const outletId = useOutletId()
  const me = useMe()
  const company = me.data?.companies.find((c) => c.outlets.some((o) => o.id === outletId))
  const outlet = company?.outlets.find((o) => o.id === outletId)
  const allowed = !!outlet && (outlet.role === 'company_admin' || outlet.role === 'supervisor')
  const admin = !!company?.admin
  const base = `/api/resto/outlets/${outletId}`
  const companyBase = company ? `/api/resto/companies/${company.id}` : ''

  const menu = useQuery<{ products: MenuProduct[] }>({ queryKey: [`${base}/menu`], enabled: allowed })
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [`${base}/stations`], enabled: allowed })
  const modifiers = useQuery<{ modifiers: OutletModifier[] }>({ queryKey: [`${base}/modifiers`], enabled: allowed })
  const categories = useQuery<{ categories: Category[] }>({ queryKey: [`${companyBase}/categories`], enabled: admin && !!companyBase })
  const companyModifiers = useQuery<{ modifiers: Modifier[] }>({ queryKey: [`${companyBase}/modifiers`], enabled: admin && !!companyBase })

  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [seeding, setSeeding] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState(ALL)
  const [showArchivedProducts, setShowArchivedProducts] = useState(false)
  const [showArchivedMods, setShowArchivedMods] = useState(false)
  const [toggling, setToggling] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()

  const rawTab = params.get('tab')
  const tab: MenuTab = rawTab === 'modifiers' ? 'modifiers' : rawTab === 'categories' && admin ? 'categories' : 'products'

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'products') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  async function toggleProductAvailability(p: MenuProduct, available: boolean) {
    if (!p.entry) return
    const key = `p-${p.productId}`
    setToggling(key)
    try {
      await request(`${base}/menu/${p.productId}`, 'PUT', {
        price: p.entry.price,
        published: p.entry.published,
        available,
        ...(p.entry.skipKitchen ? { skipKitchen: true } : { skipKitchen: false, stationId: p.entry.stationId }),
      })
      toast.success(available ? `${p.name} tersedia kembali.` : `${p.name} ditandai habis.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah ketersediaan.')
    } finally {
      setToggling(null)
    }
  }

  async function toggleProductArchive(p: MenuProduct) {
    if (!companyBase) return
    const key = `pa-${p.productId}`
    setToggling(key)
    try {
      await request(`${companyBase}/products/${p.productId}`, 'PUT', { active: !p.productActive })
      toast.success(p.productActive ? `${p.name} diarsipkan.` : `${p.name} diaktifkan kembali.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.')
    } finally {
      setToggling(null)
    }
  }

  async function toggleModifierAvailability(m: OutletModifier, available: boolean) {
    if (m.price === null) return
    const key = `m-${m.modifierId}`
    setToggling(key)
    try {
      await request(`${base}/modifiers/${m.modifierId}`, 'PUT', { price: m.price, available })
      toast.success(available ? `${m.name} tersedia kembali.` : `${m.name} ditandai habis.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah ketersediaan.')
    } finally {
      setToggling(null)
    }
  }

  async function toggleModifierArchive(m: OutletModifier) {
    if (!companyBase) return
    const key = `ma-${m.modifierId}`
    setToggling(key)
    try {
      await request(`${companyBase}/modifiers/${m.modifierId}`, 'PUT', { active: !m.active })
      toast.success(m.active ? `${m.name} diarsipkan.` : `${m.name} diaktifkan kembali.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.')
    } finally {
      setToggling(null)
    }
  }

  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  if (outletId === null || !outlet || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>Hanya supervisor dan admin perusahaan yang dapat mengatur menu outlet, dan outletnya harus tersedia untuk akun Anda.</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>

  const error = menu.error ?? stations.error ?? modifiers.error
  const ready = menu.data && stations.data && modifiers.data
  const stationName = (id: number | null) => stations.data?.stations.find((s) => s.id === id)?.name
  const routeOf = (e: MenuProduct['entry']) => !e ? '—' : e.skipKitchen ? 'Langsung siap' : stationName(e.stationId) ?? '—'

  const allProducts = menu.data?.products ?? []
  const archivedProductCount = allProducts.filter((p) => !p.productActive).length
  const visibleProductsBase = showArchivedProducts ? allProducts : allProducts.filter((p) => p.productActive)
  const categoryNames = [...new Set(visibleProductsBase.map((p) => p.categoryName).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b))
  const needle = search.trim().toLowerCase()
  const filteredProducts = visibleProductsBase.filter((p) => {
    if (categoryFilter === NONE && p.categoryName) return false
    if (categoryFilter !== ALL && categoryFilter !== NONE && p.categoryName !== categoryFilter) return false
    if (!needle) return true
    return p.name.toLowerCase().includes(needle) || (p.categoryName?.toLowerCase().includes(needle) ?? false)
  })

  const allMods = modifiers.data?.modifiers ?? []
  const archivedModCount = allMods.filter((m) => !m.active).length
  const visibleMods = showArchivedMods ? allMods : allMods.filter((m) => m.active)
  const adminFormReady = admin && !!categories.data && !!companyModifiers.data

  return <div className="max-w-5xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Menu {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Atur harga, ketersediaan stok, dan tujuan dapur untuk outlet {outlet.code}.</p>
    </div>
    {!ready && !error && <Skeleton className="h-40 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <Tabs value={tab} onValueChange={setTab} className="gap-5">
      <TabsList className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="products">Menu outlet ({allProducts.length - archivedProductCount})</TabsTrigger>
        <TabsTrigger value="modifiers">Pilihan tambahan ({allMods.length - archivedModCount})</TabsTrigger>
        {admin && <TabsTrigger value="categories">Kategori</TabsTrigger>}
      </TabsList>

      <TabsContent value="products" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari menu…"
                aria-label="Cari menu"
                className="pr-9 pl-9"
              />
              {search && <Button type="button" variant="ghost" size="icon" className="absolute top-1/2 right-1 size-7 -translate-y-1/2" aria-label="Hapus pencarian" onClick={() => setSearch('')}>
                <X className="size-3.5" />
              </Button>}
            </div>
            {categoryNames.length > 0 && <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-44" aria-label="Filter kategori"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Semua kategori</SelectItem>
                {categoryNames.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                <SelectItem value={NONE}>Tanpa kategori</SelectItem>
              </SelectContent>
            </Select>}
            {archivedProductCount > 0 && <label className="flex cursor-pointer items-center gap-2 pl-1 text-sm text-muted-foreground">
              <Checkbox checked={showArchivedProducts} onCheckedChange={(v) => setShowArchivedProducts(v === true)} />
              <span>Tampilkan arsip ({archivedProductCount})</span>
            </label>}
            {(search || categoryFilter !== ALL) && <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setCategoryFilter(ALL) }}>Reset</Button>}
          </div>
          {admin && <div className="flex flex-wrap gap-2">
            {!allProducts.length && <Button variant="outline" onClick={() => setSeeding(true)}><Sparkles />Isi contoh menu</Button>}
            <Button onClick={() => setDialog({ kind: 'company-product', productId: null })} disabled={!adminFormReady}><Plus />Tambah produk</Button>
          </div>}
        </div>

        {(() => {
          const emptyProducts = !allProducts.length
            ? <div className="mx-auto max-w-md space-y-3 py-2">
              <p className="text-muted-foreground">Belum ada produk di katalog.</p>
              {admin ? <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setSeeding(true)}><Sparkles />Isi contoh menu</Button>
                <Button variant="outline" onClick={() => setDialog({ kind: 'company-product', productId: null })} disabled={!adminFormReady}><Plus />Tambah manual</Button>
              </div> : <p className="text-xs text-muted-foreground">Minta admin perusahaan menambah produk dari halaman ini.</p>}
            </div>
            : 'Tidak ada menu yang cocok dengan filter.'
          const renderAvailability = (p: MenuProduct) => {
            const published = !!p.entry?.published
            const available = !!p.entry?.available
            return published
              ? <div className="flex items-center gap-2">
                <Switch
                  checked={available}
                  disabled={toggling === `p-${p.productId}`}
                  aria-label={`Ketersediaan ${p.name}`}
                  onCheckedChange={(checked) => void toggleProductAvailability(p, checked)}
                />
                <span className={available ? 'text-xs text-muted-foreground' : 'text-xs font-medium text-destructive'}>
                  {available ? 'Tersedia' : 'Habis'}
                </span>
              </div>
              : <Badge variant="secondary">Tidak dijual</Badge>
          }
          return <ResponsiveTable
            rows={filteredProducts}
            rowKey={(p) => p.productId}
            empty={emptyProducts}
            cardTitle={(p) => <div className="flex flex-wrap items-center gap-2">
              <span className={p.productActive ? 'font-medium' : 'font-medium text-muted-foreground line-through'}>{p.name}</span>
              {!p.productActive && <Badge variant="outline">Diarsipkan</Badge>}
            </div>}
            cardSubtitle={(p) => p.categoryName ? <div className="text-xs text-muted-foreground">{p.categoryName}</div> : null}
            cardFields={[
              { id: 'price', label: 'Harga', className: 'font-medium tabular-nums', cell: (p) => p.entry ? rupiah(p.entry.price) : '—' },
              { id: 'available', label: 'Tersedia', cell: renderAvailability },
              { id: 'kitchen', label: 'Dapur', className: 'text-muted-foreground', cell: (p) => routeOf(p.entry) },
            ]}
            columns={[
              {
                id: 'product', header: 'Produk',
                cell: (p) => <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={p.productActive ? 'font-medium' : 'font-medium text-muted-foreground line-through'}>{p.name}</span>
                    {!p.productActive && <Badge variant="outline">Diarsipkan</Badge>}
                  </div>
                  {p.categoryName && <div className="text-xs text-muted-foreground">{p.categoryName}</div>}
                </>,
              },
              { id: 'price', header: 'Harga', cellClassName: 'tabular-nums', cell: (p) => p.entry ? rupiah(p.entry.price) : '—' },
              { id: 'kitchen', header: 'Dapur', cellClassName: 'text-muted-foreground', cell: (p) => routeOf(p.entry) },
              { id: 'available', header: 'Tersedia', cell: renderAvailability },
            ]}
            actions={(p) => <span className="inline-flex gap-1">
              <Button variant="ghost" size="icon" className="size-9" aria-label={`Atur menu ${p.name}`}
                onClick={() => setDialog(admin && adminFormReady ? { kind: 'company-product', productId: p.productId } : { kind: 'outlet-product', product: p })}>
                <Pencil className="size-4" />
              </Button>
              {admin && <Button variant="ghost" size="icon" className="size-9" disabled={toggling === `pa-${p.productId}`}
                aria-label={`${p.productActive ? 'Arsipkan' : 'Aktifkan kembali'} ${p.name}`}
                onClick={() => void toggleProductArchive(p)}>
                {p.productActive ? <Archive className="size-4" /> : <ArchiveRestore className="size-4" />}
              </Button>}
            </span>}
          />
        })()}
      </TabsContent>

      <TabsContent value="modifiers" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">Tambahan atau pilihan untuk produk, seperti Extra keju atau Level pedas. Harga dan stok berlaku di outlet ini.</p>
            {archivedModCount > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={showArchivedMods} onCheckedChange={(v) => setShowArchivedMods(v === true)} />
              <span>Tampilkan arsip ({archivedModCount})</span>
            </label>}
          </div>
          {admin && <Button onClick={() => setDialog({ kind: 'modifier-create' })}><Plus />Tambah pilihan tambahan</Button>}
        </div>
        {(() => {
          const renderModAvailability = (m: OutletModifier) => m.price !== null
            ? <div className="flex items-center gap-2">
              <Switch
                checked={m.available}
                disabled={toggling === `m-${m.modifierId}`}
                aria-label={`Ketersediaan ${m.name}`}
                onCheckedChange={(checked) => void toggleModifierAvailability(m, checked)}
              />
              <span className={m.available ? 'text-xs text-muted-foreground' : 'text-xs font-medium text-destructive'}>
                {m.available ? 'Tersedia' : 'Habis'}
              </span>
            </div>
            : <Badge variant="secondary">Belum ditawarkan</Badge>
          const renderModActions = (m: OutletModifier) => <span className="inline-flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'modifier-price', modifier: m })}>Atur harga</Button>
            {admin && <>
              <Button variant="ghost" size="icon" className="size-9" aria-label={`Ubah nama ${m.name}`} onClick={() => setDialog({ kind: 'modifier-rename', modifier: m })}><Pencil className="size-4" /></Button>
              <Button variant="ghost" size="icon" className="size-9" disabled={toggling === `ma-${m.modifierId}`}
                aria-label={`${m.active ? 'Arsipkan' : 'Aktifkan kembali'} ${m.name}`} onClick={() => void toggleModifierArchive(m)}>
                {m.active ? <Archive className="size-4" /> : <ArchiveRestore className="size-4" />}
              </Button>
            </>}
          </span>
          return <ResponsiveTable
            rows={visibleMods}
            rowKey={(m) => m.modifierId}
            empty="Belum ada pilihan tambahan aktif."
            cardTitle={(m) => <div className="flex flex-wrap items-center gap-2">
              <span className={m.active ? 'font-medium' : 'font-medium text-muted-foreground line-through'}>{m.name}</span>
              {!m.active && <Badge variant="outline">Diarsipkan</Badge>}
            </div>}
            cardFields={[
              { id: 'price', label: 'Harga', className: 'font-medium tabular-nums', cell: (m) => m.price === null ? '—' : rupiah(m.price) },
              { id: 'available', label: 'Tersedia', cell: renderModAvailability },
            ]}
            cardFooter={renderModActions}
            columns={[
              {
                id: 'name', header: 'Pilihan tambahan',
                cell: (m) => <div className="flex flex-wrap items-center gap-2">
                  <span className={m.active ? 'font-medium' : 'font-medium text-muted-foreground line-through'}>{m.name}</span>
                  {!m.active && <Badge variant="outline">Diarsipkan</Badge>}
                </div>,
              },
              { id: 'price', header: 'Harga tambahan', cellClassName: 'tabular-nums', cell: (m) => m.price === null ? '—' : rupiah(m.price) },
              { id: 'available', header: 'Tersedia', cell: renderModAvailability },
            ]}
            actions={renderModActions}
          />
        })()}
      </TabsContent>

      {admin && companyBase && <TabsContent value="categories">
        <NamedPanel url={`${companyBase}/categories`} listKey="categories" title="Kategori" description="Pengelompokan produk untuk semua outlet, misalnya Makanan atau Minuman." noun="kategori" hideHeading />
      </TabsContent>}
    </Tabs>}

    {seeding && <FormDialog title="Isi contoh menu?" description="Menu berikut ditambahkan ke katalog dan langsung dijual di outlet ini. Harga bisa diubah dan menu bisa diarsipkan nanti."
      submit={`Tambahkan ${SAMPLE_MENU.length} menu`} busyLabel="Menambahkan…" onClose={() => setSeeding(false)}
      onSubmit={async () => {
        const { count } = await request<{ count: number }>(`${base}/quick-menu`, 'POST', { items: SAMPLE_MENU })
        void queryClient.invalidateQueries()
        toast.success(`${count} contoh menu ditambahkan.`)
        setSeeding(false)
      }}>
      <ul className="divide-y rounded-md border text-sm">{SAMPLE_MENU.map((m) => <li key={m.name} className="flex justify-between gap-3 px-3 py-1.5">
        <span>{m.name} <span className="text-muted-foreground">· {m.category}{m.skipKitchen ? ' · langsung siap' : ''}</span></span><span className="tabular-nums">{rupiah(m.price)}</span></li>)}</ul>
    </FormDialog>}

    {ready && adminFormReady && dialog?.kind === 'company-product' && <ProductFormDialog
      base={companyBase}
      productId={dialog.productId}
      categories={categories.data.categories}
      modifiers={companyModifiers.data.modifiers}
      onClose={() => setDialog(null)}
    />}

    {ready && dialog?.kind === 'outlet-product' && (() => { const p = dialog.product; return <FormDialog title={`Menu ${p.name}`} description="Produk yang dijual bisa dipesan di outlet ini. Pilih dapur yang aktif, atau Langsung siap untuk yang tidak perlu dimasak." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        const route = String(data.get('route'))
        await request(`${base}/menu/${p.productId}`, 'PUT', {
          price: Number(data.get('price')), published: data.has('published'), available: data.has('available'),
          ...(route === SKIP ? { skipKitchen: true } : route === NONE ? { skipKitchen: false, stationId: null } : { skipKitchen: false, stationId: Number(route) }),
        })
        toast.success(`Menu ${p.name} disimpan.`); setDialog(null)
      }}>
      <div className="grid gap-2"><Label htmlFor="menu-price">Harga</Label><MoneyInput id="menu-price" name="price" required defaultValue={p.entry?.price} /></div>
      <div className="grid gap-2"><Label htmlFor="menu-route">Dapur</Label>
        <Select name="route" defaultValue={p.entry?.skipKitchen ? SKIP : p.entry?.stationId ? String(p.entry.stationId) : NONE}>
          <SelectTrigger id="menu-route" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Belum dipilih</SelectItem>
            <SelectItem value={SKIP}>Langsung siap (tanpa dapur)</SelectItem>
            {stations.data.stations.filter((s) => s.active || s.id === p.entry?.stationId).map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}{s.active ? '' : ' (diarsipkan)'}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2"><Checkbox id="menu-published" name="published" defaultChecked={p.entry?.published} /><Label htmlFor="menu-published">Dijual di outlet ini</Label></div>
      <div className="flex items-center gap-2"><Checkbox id="menu-available" name="available" defaultChecked={p.entry?.available ?? true} /><Label htmlFor="menu-available">Tersedia (belum habis)</Label></div>
    </FormDialog> })()}

    {ready && dialog?.kind === 'modifier-price' && (() => { const m = dialog.modifier; return <FormDialog title={`Harga ${m.name}`} description="Harga tambahan per pesanan, hanya untuk outlet ini." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        await request(`${base}/modifiers/${m.modifierId}`, 'PUT', { price: Number(data.get('price')), available: data.has('available') })
        toast.success(`Pilihan tambahan ${m.name} disimpan.`); setDialog(null)
      }}>
      <div className="grid gap-2"><Label htmlFor="mod-price">Harga tambahan</Label><MoneyInput id="mod-price" name="price" required defaultValue={m.price ?? undefined} /></div>
      <div className="flex items-center gap-2"><Checkbox id="mod-available" name="available" defaultChecked={m.price === null ? true : m.available} /><Label htmlFor="mod-available">Tersedia (belum habis)</Label></div>
    </FormDialog> })()}

    {admin && companyBase && dialog?.kind === 'modifier-create' && <FormDialog title="Tambah pilihan tambahan" description="Nama pilihan tambahan berlaku untuk semua outlet; harga diatur per outlet." submit="Tambah" busyLabel="Menambah…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        const name = String(data.get('name') ?? '')
        const created = await request<{ modifier: Modifier }>(`${companyBase}/modifiers`, 'POST', { name })
        const rawPrice = String(data.get('price') ?? '').trim()
        if (rawPrice !== '') {
          await request(`${base}/modifiers/${created.modifier.id}`, 'PUT', { price: Number(rawPrice), available: true })
        }
        toast.success(`${name} ditambahkan.`); setDialog(null)
      }}>
      <div className="grid gap-2"><Label htmlFor="new-mod-name">Nama</Label><Input id="new-mod-name" name="name" required maxLength={50} placeholder="mis. Extra keju" autoComplete="off" /></div>
      <div className="grid gap-2"><Label htmlFor="new-mod-price">Harga di {outlet.name} (opsional)</Label><MoneyInput id="new-mod-price" name="price" placeholder="5.000" /></div>
    </FormDialog>}

    {admin && companyBase && dialog?.kind === 'modifier-rename' && (() => { const m = dialog.modifier; return <FormDialog title={`Ubah ${m.name}`} description="Nama pilihan tambahan berlaku di semua outlet." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        await request(`${companyBase}/modifiers/${m.modifierId}`, 'PUT', { name: data.get('name') })
        toast.success('Pilihan tambahan disimpan.'); setDialog(null)
      }}>
      <div className="grid gap-2"><Label htmlFor="edit-mod-name">Nama</Label><Input id="edit-mod-name" name="name" required maxLength={50} defaultValue={m.name} autoComplete="off" /></div>
    </FormDialog> })()}
  </div>
}
