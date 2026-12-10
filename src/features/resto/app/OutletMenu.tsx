/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Separator } from '@/ui/components/separator'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { MenuProduct, OutletModifier, Station } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import { rupiah } from './format'

const NONE = 'none', SKIP = 'skip'
type Dialog = { kind: 'product'; product: MenuProduct } | { kind: 'modifier'; modifier: OutletModifier }

/** The menu of one outlet: price, publication, stock, and kitchen routing per product, and the price of each modifier. */
export default function OutletMenu() {
  const outletId = useOutletId()
  const me = useMe()
  const base = `/api/resto/outlets/${outletId}`
  const allowed = (() => { const o = me.data?.companies.flatMap((c) => c.outlets).find((x) => x.id === outletId); return !!o && (o.role === 'company_admin' || o.role === 'supervisor') })()
  const menu = useQuery<{ products: MenuProduct[] }>({ queryKey: [`${base}/menu`], enabled: allowed })
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [`${base}/stations`], enabled: allowed })
  const modifiers = useQuery<{ modifiers: OutletModifier[] }>({ queryKey: [`${base}/modifiers`], enabled: allowed })
  const [dialog, setDialog] = useState<Dialog | null>(null)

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

  return <div className="space-y-8">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Menu outlet</h1><p className="text-sm text-muted-foreground">Produk berasal dari katalog perusahaan. Harga, ketersediaan, dan dapur di sini hanya berlaku untuk outlet ini.</p></div>
    {!ready && !error && <Skeleton className="h-40 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <>
      <section className="space-y-3" aria-labelledby="menu-title">
        <h2 id="menu-title" className="text-lg font-semibold">Produk</h2>
        <Table>
          <TableHeader><TableRow><TableHead>Produk</TableHead><TableHead>Harga</TableHead><TableHead>Dapur</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {!menu.data.products.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Belum ada produk di katalog perusahaan.</TableCell></TableRow>}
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
      <Separator />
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
    </>}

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
