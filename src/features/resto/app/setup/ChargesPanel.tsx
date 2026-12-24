/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { ROUNDINGS, type OutletCharges, type OutletDetail } from '../../contract'
import { rupiah } from '../format'

function Percent({ id, label, help, step, value }: { id: string; label: string; help: string; step: number; value: number }) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label} (%)</Label>
    <Input id={id} name={id} type="number" inputMode="decimal" required min={0} max={100} step={step} defaultValue={value} />
    <p className="text-xs text-muted-foreground">{help}</p>
  </div>
}

function ChargesForm({ charges, url }: { charges: OutletCharges; url: string }) {
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await request(`${url}/charges`, 'PUT', {
        serviceBps: Math.round(Number(data.get('service')) * 100), taxBps: Math.round(Number(data.get('tax')) * 100),
        rounding: Number(data.get('rounding')), cashierDiscountPct: Number(data.get('discount')),
      })
      toast.success('Pengaturan biaya disimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pengaturan biaya.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={save} className="grid max-w-md gap-4">
    <Percent id="service" label="Biaya layanan" help="Hanya untuk makan di tempat. 0 berarti tidak dipakai." step={0.01} value={charges.serviceBps / 100} />
    <Percent id="tax" label="Pajak restoran (PB1)" help="Dihitung dari jumlah termasuk biaya layanan. 0 berarti tidak dipakai." step={0.01} value={charges.taxBps / 100} />
    <div className="space-y-2">
      <Label htmlFor="rounding">Pembulatan total</Label>
      <Select name="rounding" defaultValue={String(charges.rounding)}>
        <SelectTrigger id="rounding" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{ROUNDINGS.map((r) => <SelectItem key={r} value={String(r)}>{r ? `Ke ${rupiah(r)} terdekat` : 'Tanpa pembulatan'}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <Percent id="discount" label="Batas diskon kasir" help="Diskon di atas batas ini hanya oleh supervisor atau admin. 0 berarti kasir tidak boleh memberi diskon." step={1} value={charges.cashierDiscountPct} />
    <div><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan biaya'}</Button></div>
  </form>
}

/** Service charge, PB1, rounding, and the cashier's discount limit. Paid orders keep the amounts they were paid with. */
export default function ChargesPanel({ outletId }: { outletId: number }) {
  const url = `/api/resto/outlets/${outletId}`
  const outlet = useQuery<{ outlet: OutletDetail }>({ queryKey: [url] })
  const o = outlet.data?.outlet
  return <section className="space-y-3">
    <p className="text-sm text-muted-foreground">Harga menu belum termasuk pajak dan layanan; keduanya ditambahkan sebagai baris sendiri. Pesanan yang sudah lunas tidak berubah.</p>
    {outlet.isPending && <Skeleton className="h-32 w-full" />}
    {outlet.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>}
    {o && <ChargesForm key={JSON.stringify(o.charges)} charges={o.charges} url={url} />}
  </section>
}
