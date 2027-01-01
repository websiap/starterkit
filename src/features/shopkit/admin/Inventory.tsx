/** @jsxImportSource react */
import { allowed } from '../access-client'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { History } from 'lucide-react'
import { toast } from 'sonner'
import type { StockRow } from '@/features/shopkit/contract'
import { formatNumber } from '@/features/shopkit/format'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { NumberInput } from './NumberInput'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

type Adjusting = { row: StockRow; mode: 'add' | 'set' }

/** Produk > Kelola Stok (`/admin/product/inventory`): every stock rule of products that track stock, lowest first. */
export default function Inventory() {
  const table = useDataTable<StockRow>({ endpoint: '/api/admin/shopkit/inventory', defaultSort: 'stock' })
  const [adjusting, setAdjusting] = useState<Adjusting | null>(null)
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  const columns: Column<StockRow>[] = [
    { id: 'product_name', header: 'Produk', sortable: true, className: 'max-w-80', cell: (row) => <div className="min-w-0">
      <Link className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/product/edit/${row.product_code}`}>{row.product_name}</Link>
      {(variationsOn || row.rule !== '*') && <p className="break-words text-xs text-muted-foreground sm:truncate">{row.rule === '*' ? 'Semua variasi' : row.rule}</p>}
    </div> },
    { id: 'sku', header: 'SKU', cell: (row) => row.sku || <span className="text-muted-foreground">–</span> },
    { id: 'stock', header: 'Stok', sortable: true, cell: (row) => <span className={cn('tabular-nums', row.stock <= 0 && 'font-medium text-destructive')}>{formatNumber(row.stock)}</span> },
  ]
  return <div className="space-y-6">
    <PageHeader title="Kelola Stok" description="Tambah stok saat barang datang, atau setel angkanya setelah menghitung ulang. Setiap perubahan tercatat."
      actions={allowed('report.stock') && <Button variant="outline" asChild><Link to="/admin/report/stock"><History />Riwayat Stok</Link></Button>} />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />
    <DataTable table={table} columns={columns} rowKey={(row) => row.id} searchPlaceholder="Cari produk atau SKU…" empty="Belum ada produk yang dilacak stoknya."
      mobileCards={(row) => <div className="space-y-3 p-4">
        <div className="min-w-0 text-sm">
          <Link className="block break-words font-medium hover:text-primary hover:underline" to={`/admin/product/edit/${row.product_code}`}>{row.product_name}</Link>
          {(variationsOn || row.rule !== '*') && <p className="break-words text-xs text-muted-foreground">{row.rule === '*' ? 'Semua variasi' : row.rule}</p>}
        </div>
        <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-xs text-muted-foreground">SKU</dt>
          <dd className="min-w-0 break-words">{row.sku || <span className="text-muted-foreground">–</span>}</dd>
          <dt className="text-xs text-muted-foreground">Stok</dt>
          <dd className={cn('tabular-nums', row.stock <= 0 && 'font-medium text-destructive')}>{formatNumber(row.stock)}</dd>
        </dl>
        {allowed('product.stock') && <div className="flex gap-2 pt-1">
          <Button size="sm" variant="outline" onClick={() => setAdjusting({ row, mode: 'add' })}>Tambah</Button>
          <Button size="sm" variant="ghost" onClick={() => setAdjusting({ row, mode: 'set' })}>Setel</Button>
        </div>}
      </div>}
      actions={(row) => <div className="flex justify-end gap-1">
        {allowed('product.stock') && <><Button size="sm" variant="outline" onClick={() => setAdjusting({ row, mode: 'add' })}>Tambah</Button>
        <Button size="sm" variant="ghost" onClick={() => setAdjusting({ row, mode: 'set' })}>Setel</Button></>}
      </div>} />
    {adjusting && <AdjustDialog key={`${adjusting.row.id}-${adjusting.mode}`} adjusting={adjusting} onClose={() => setAdjusting(null)} />}
  </div>
}

function AdjustDialog({ adjusting: { row, mode }, onClose }: { adjusting: Adjusting; onClose: () => void }) {
  const [qty, setQty] = useState<number | null>(mode === 'set' ? row.stock : null)
  const [busy, setBusy] = useState(false)
  const final = qty === null ? null : mode === 'add' ? row.stock + qty : qty

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (qty === null) return
    setBusy(true)
    try {
      await request(`/api/admin/shopkit/inventory/${row.id}`, 'POST', { mode, qty })
      toast.success('Stok diperbarui.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memperbarui stok.') } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-sm">
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{mode === 'add' ? 'Tambah stok' : 'Setel stok'}</DialogTitle>
          <DialogDescription>{row.product_name}{row.rule !== '*' ? ` · ${row.rule}` : ''}. Stok sekarang {formatNumber(row.stock)}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="qty">{mode === 'add' ? 'Jumlah ditambahkan (minus untuk mengurangi)' : 'Stok baru'}</Label>
          <NumberInput id="qty" autoFocus negative value={qty} onChange={setQty} />
          {final !== null && <p className="text-xs text-muted-foreground">Stok menjadi {formatNumber(final)}.</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy || qty === null || (mode === 'add' && qty === 0)}>Simpan</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
