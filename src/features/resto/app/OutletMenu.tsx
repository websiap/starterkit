/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Pencil, Sparkles } from 'lucide-react'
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { queryClient, request } from '@/ui/shared'
import type { MenuProduct, OutletModifier, QuickItem, Station } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import { rupiah } from './format'

const NONE = 'none', SKIP = 'skip'
type Dialog = { kind: 'product'; product: MenuProduct } | { kind: 'modifier'; modifier: OutletModifier }

/** The menu of one outlet: price, publication, stock, and kitchen routing per product, and the price of each modifier. */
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

export default function OutletMenu() {
  const outletId = useOutletId()
  const me = useMe()
  const base = `/api/resto/outlets/${outletId}`
  const allowed = (() => { const o = me.data?.companies.flatMap((c) => c.outlets).find((x) => x.id === outletId); return !!o && (o.role === 'company_admin' || o.role === 'supervisor') })()
  const menu = useQuery<{ products: MenuProduct[] }>({ queryKey: [`${base}/menu`], enabled: allowed })
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [`${base}/stations`], enabled: allowed })
  const modifiers = useQuery<{ modifiers: OutletModifier[] }>({ queryKey: [`${base}/modifiers`], enabled: allowed })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const admin = !!me.data?.companies.some((c) => c.admin && c.outlets.some((o) => o.id === outletId))
  const [seeding, setSeeding] = useState(false)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'modifiers' ? 'modifiers' : 'products'

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'products') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  if (outletId === null || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>Hanya supervisor dan admin perusahaan yang dapat mengatur menu outlet, dan outletnya harus tersedia untuk akun Anda.</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>
  const error = menu.error ?? stations.error ?? modifiers.error
  const ready = menu.data && stations.data && modifiers.data
  const stationName = (id: number | null) => stations.data?.stations.find((s) => s.id === id)?.name
  const routeOf = (e: MenuProduct['entry']) => !e ? '—' : e.skipKitchen ? 'Langsung siap' : stationName(e.stationId) ?? '—'

  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Menu outlet</h1><p className="text-sm text-muted-foreground">Produk berasal dari katalog perusahaan. Harga, ketersediaan, dan dapur di sini hanya berlaku untuk outlet ini.</p></div>
    {!ready && !error && <Skeleton className="h-40 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <Tabs value={tab} onValueChange={setTab} className="gap-6">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="products">Produk</TabsTrigger>
        <TabsTrigger value="modifiers">Pilihan tambahan</TabsTrigger>
      </TabsList>
      <TabsContent value="products">
        <section className="space-y-3" aria-labelledby="menu-title">
          <h2 id="menu-title" className="text-lg font-semibold">Produk</h2>
          <Table>
            <TableHeader><TableRow><TableHead>Produk</TableHead><TableHead>Harga</TableHead><TableHead>Dapur</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {!menu.data.products.length && <TableRow><TableCell colSpan={5} className="whitespace-normal py-8 text-center">
                <div className="mx-auto max-w-md space-y-3">
                  <p className="text-muted-foreground">Belum ada produk di katalog perusahaan.</p>
                  {admin ? <>
                    <Button onClick={() => setSeeding(true)}><Sparkles />Isi contoh menu</Button>
                    <p className="text-xs text-muted-foreground">{SAMPLE_MENU.length} menu makanan dan minuman dengan harga contoh, langsung dijual di outlet ini. Bisa diubah atau dihapus nanti.</p>
                  </> : <p className="text-xs text-muted-foreground">Minta admin perusahaan menambah produk, atau mengisi contoh menu dari halaman ini.</p>}
                </div>
              </TableCell></TableRow>}
              {menu.data.products.map((p) => <TableRow key={p.productId}>
                <TableCell><div className="font-medium">{p.name}</div>{p.categoryName && <div className="text-xs text-muted-foreground">{p.categoryName}</div>}</TableCell>
                <TableCell>{p.entry ? rupiah(p.entry.price) : '—'}</TableCell>
                <TableCell>{routeOf(p.entry)}</TableCell>
                <TableCell><span className="flex flex-wrap gap-1.5">
                  <Badge variant={p.entry?.published ? 'default' : 'secondary'}>{p.entry?.published ? 'Dijual' : 'Tidak dijual'}</Badge>
                  {p.entry?.published && !p.entry.available && <Badge variant="destructive">Habis</Badge>}
                  {!p.productActive && <Badge variant="outline">Produk diarsipkan</Badge>}
                </span></TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="icon" className="size-10" aria-label={`Atur menu ${p.name}`} onClick={() => setDialog({ kind: 'product', product: p })}><Pencil /></Button></TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </section>
      </TabsContent>
      <TabsContent value="modifiers">
        <section className="space-y-3" aria-labelledby="mods-title">
          <h2 id="mods-title" className="text-lg font-semibold">Pilihan tambahan</h2>
          <Table>
            <TableHeader><TableRow><TableHead>Pilihan tambahan</TableHead><TableHead>Harga tambahan</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {!modifiers.data.modifiers.length && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Belum ada pilihan tambahan di katalog perusahaan.</TableCell></TableRow>}
              {modifiers.data.modifiers.map((m) => <TableRow key={m.modifierId}>
                <TableCell className="font-medium">{m.name}</TableCell>
                <TableCell>{m.price === null ? '—' : rupiah(m.price)}</TableCell>
                <TableCell><span className="flex flex-wrap gap-1.5">
                  <Badge variant={m.price !== null && m.available ? 'default' : 'secondary'}>{m.price === null ? 'Belum ditawarkan' : m.available ? 'Tersedia' : 'Habis'}</Badge>
                  {!m.active && <Badge variant="outline">Diarsipkan</Badge>}
                </span></TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="icon" className="size-10" aria-label={`Atur pilihan tambahan ${m.name}`} onClick={() => setDialog({ kind: 'modifier', modifier: m })}><Pencil /></Button></TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </section>
      </TabsContent>
    </Tabs>}

    {seeding && <FormDialog title="Isi contoh menu?" description="Menu berikut ditambahkan ke katalog perusahaan dan langsung dijual di outlet ini. Harga bisa diubah dan menu bisa dihapus nanti."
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
    {ready && dialog?.kind === 'product' && (() => { const p = dialog.product; return <FormDialog title={`Menu ${p.name}`} description="Produk yang dijual bisa dipesan di outlet ini. Pilih dapur yang aktif, atau Langsung siap untuk yang tidak perlu dimasak." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        const route = String(data.get('route'))
        await request(`${base}/menu/${p.productId}`, 'PUT', {
          price: Number(data.get('price')), published: data.has('published'), available: data.has('available'),
          ...(route === SKIP ? { skipKitchen: true } : route === NONE ? { skipKitchen: false, stationId: null } : { skipKitchen: false, stationId: Number(route) }),
        })
        toast.success(`Menu ${p.name} disimpan.`); setDialog(null)
      }}>
      <div className="space-y-2"><Label htmlFor="menu-price">Harga (Rp)</Label><Input id="menu-price" name="price" type="number" inputMode="numeric" required min={0} max={10000000000} step={1} defaultValue={p.entry?.price} /></div>
      <div className="space-y-2"><Label htmlFor="menu-route">Dapur</Label>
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

    {ready && dialog?.kind === 'modifier' && (() => { const m = dialog.modifier; return <FormDialog title={`Pilihan tambahan ${m.name}`} description="Harga tambahan per pesanan, hanya untuk outlet ini." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        await request(`${base}/modifiers/${m.modifierId}`, 'PUT', { price: Number(data.get('price')), available: data.has('available') })
        toast.success(`Modifier ${m.name} disimpan.`); setDialog(null)
      }}>
      <div className="space-y-2"><Label htmlFor="mod-price">Harga tambahan (Rp)</Label><Input id="mod-price" name="price" type="number" inputMode="numeric" required min={0} max={10000000000} step={1} defaultValue={m.price ?? undefined} /></div>
      <div className="flex items-center gap-2"><Checkbox id="mod-available" name="available" defaultChecked={m.price === null ? true : m.available} /><Label htmlFor="mod-available">Tersedia (belum habis)</Label></div>
    </FormDialog> })()}
  </div>
}
