/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Percent, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { TaxFee, TaxFeeInput } from '../contract'
import { chargeOf, describeRate } from '../pricing'
import { errorMessage } from '../app/format'
import { MoneyInput, rupiah } from '../app/money'

/** `/admin/pajak` (SPEC: "Pajak & biaya"): rules added on top of ticket prices, attached per ticket. */
export default function TaxesFees() {
  const { data, error } = useQuery<TaxFee[]>({ queryKey: ['/api/pajak'] })
  const [editing, setEditing] = useState<TaxFee | 'new' | null>(null)
  const [removing, setRemoving] = useState<TaxFee | null>(null)

  return <div className="space-y-6">
    <PageHeader title="Pajak & biaya" description="Ditambahkan di atas harga tiket yang memakainya. Pilih per tiket di lembar tiket."
      actions={<Button onClick={() => setEditing('new')}><Plus />Tambah</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    {data?.length === 0 && <EmptyState icon={Percent} title="Belum ada pajak atau biaya" description="Misalnya PPN 11% atau biaya layanan Rp2.500 per tiket."
      action={<Button onClick={() => setEditing('new')}><Plus />Tambah</Button>} />}
    {data && data.length > 0 && <ul className="divide-y rounded-xl border bg-card">
      {data.map((rule) => <li key={rule.id} className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">{rule.name}<Badge variant={rule.kind === 'tax' ? 'secondary' : 'outline'}>{rule.kind === 'tax' ? 'Pajak' : 'Biaya'}</Badge>
            {rule.auto_add && <Badge variant="outline">Otomatis di tiket baru</Badge>}</p>
          <p className="truncate text-sm text-muted-foreground">{describeRate(rule)}{rule.calculation === 'fixed' ? ' per unit' : ''} · {rule.tickets ? `${rule.tickets} tiket` : 'Belum dipakai tiket'}{rule.description ? ` · ${rule.description}` : ''}</p>
        </div>
        <RowActions label={`Aksi untuk ${rule.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(rule) }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(rule) }]} />
      </li>)}
    </ul>}
    {editing && <TaxFeeDialog rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.name ?? ''}”?`} description="Dilepas dari semua tiket. Pesanan yang sudah ada tetap dengan jumlah yang tercatat."
      onConfirm={async () => { if (removing) { await request(`/api/admin/pajak/${removing.id}`, 'DELETE'); toast.success('Dihapus.') } }} />
  </div>
}

function TaxFeeDialog({ rule, onClose }: { rule: TaxFee | null; onClose: () => void }) {
  const [form, setForm] = useState<TaxFeeInput>(rule
    ? { name: rule.name, description: rule.description, kind: rule.kind, calculation: rule.calculation, rate: rule.rate, auto_add: rule.auto_add }
    : { name: '', description: '', kind: 'tax', calculation: 'percent', rate: 11, auto_add: false })
  const [rateText, setRateText] = useState(String(form.rate).replace('.', ','))
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof TaxFeeInput>(key: K, value: TaxFeeInput[K]) => setForm((f) => ({ ...f, [key]: value }))
  const example = form.rate > 0 ? chargeOf({ ...form, id: 0 }, 100_000, 1) : 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await request(rule ? `/api/admin/pajak/${rule.id}` : '/api/admin/pajak', rule ? 'PUT' : 'POST', form)
      toast.success('Disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  const choice = <T extends string>(value: T, current: T, label: string, onPick: (v: T) => void) =>
    <button type="button" aria-pressed={value === current} onClick={() => onPick(value)}
      className={cn('flex-1 rounded-md border px-3 py-2 text-sm', value === current ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-accent')}>{label}</button>

  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>{rule ? 'Ubah pajak atau biaya' : 'Pajak atau biaya baru'}</DialogTitle>
          <DialogDescription>Perubahan berlaku untuk pesanan berikutnya. Pesanan yang sudah ada tidak berubah.</DialogDescription></DialogHeader>
        <div className="space-y-2"><Label htmlFor="tf-name">Nama</Label><Input id="tf-name" required autoFocus maxLength={60} placeholder="PPN, Biaya layanan" value={form.name} onChange={(e) => set('name', e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="tf-desc">Keterangan <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input id="tf-desc" maxLength={200} value={form.description} onChange={(e) => set('description', e.target.value)} /></div>
        <div className="space-y-2"><p className="text-sm font-medium">Jenis</p><div className="flex gap-2">{choice('tax', form.kind, 'Pajak', (v) => set('kind', v))}{choice('fee', form.kind, 'Biaya', (v) => set('kind', v))}</div></div>
        <div className="space-y-2"><p className="text-sm font-medium">Perhitungan</p><div className="flex gap-2">
          {choice('percent', form.calculation, 'Persen', (v) => { set('calculation', v); set('rate', 11); setRateText('11') })}
          {choice('fixed', form.calculation, 'Nominal per unit', (v) => { set('calculation', v); set('rate', 2500) })}
        </div></div>
        <div className="space-y-2"><Label htmlFor="tf-rate">{form.calculation === 'percent' ? 'Persen' : 'Nominal'}</Label>
          {form.calculation === 'percent'
            ? <div className="flex items-center gap-2"><Input id="tf-rate" inputMode="decimal" className="w-28" value={rateText}
              onChange={(e) => { setRateText(e.target.value); const n = Number(e.target.value.replace(',', '.')); set('rate', Number.isFinite(n) ? n : 0) }} /><span className="text-sm text-muted-foreground">%</span></div>
            : <MoneyInput id="tf-rate" className="w-40" value={form.rate} onChange={(v) => set('rate', v ?? 0)} />}
          {example > 0 && <p className="text-sm text-muted-foreground">Pada tiket {rupiah(100_000)}, menambah {rupiah(example)}.</p>}
        </div>
        <label className="flex items-start gap-3 text-sm"><Checkbox checked={form.auto_add} onCheckedChange={(v) => set('auto_add', v === true)} className="mt-0.5" />
          <span><span className="font-medium">Tambahkan otomatis ke tiket baru</span><span className="block text-muted-foreground">Tiket yang sudah ada tidak berubah.</span></span></label>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
