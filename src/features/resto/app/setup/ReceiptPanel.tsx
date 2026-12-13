/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import type { OutletDetail } from '../../contract'
import { rupiah } from '../format'

function ReceiptPreview({ outlet, header, footer }: { outlet: OutletDetail; header: string; footer: string }) {
  return <div className="space-y-2">
    <p className="text-xs font-medium text-muted-foreground">Pratinjau struk</p>
    <article className="w-full max-w-sm space-y-2.5 rounded-lg border border-dashed bg-muted/30 p-4 font-mono text-xs" aria-label="Pratinjau struk">
      <header className="space-y-0.5 text-center">
        <div className="font-semibold text-foreground">{outlet.name}</div>
        {outlet.address && <div className="text-muted-foreground">{outlet.address}</div>}
        {header.trim() && <div className="whitespace-pre-line text-foreground">{header}</div>}
      </header>
      <div className="border-y border-dashed py-1.5 text-muted-foreground">
        <div>#001 · Makan di tempat · Meja 1</div>
      </div>
      <ul className="space-y-1 text-muted-foreground">
        <li className="flex justify-between gap-2"><span>1 × Nasi Goreng</span><span>{rupiah(20000)}</span></li>
        <li className="flex justify-between gap-2"><span>1 × Es Teh</span><span>{rupiah(5000)}</span></li>
      </ul>
      <div className="border-t border-dashed pt-1.5">
        <div className="flex justify-between font-semibold text-foreground"><span>Total</span><span>{rupiah(25000)}</span></div>
      </div>
      {footer.trim() && <footer className="whitespace-pre-line pt-1 text-center text-foreground">{footer}</footer>}
    </article>
  </div>
}

function ReceiptForm({ outlet, url, stacked, onSaved }: { outlet: OutletDetail; url: string; stacked: boolean; onSaved?: () => void }) {
  const [header, setHeader] = useState(outlet.receiptHeader)
  const [footer, setFooter] = useState(outlet.receiptFooter)
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try { await request(`${url}/receipt`, 'PUT', { header, footer }); toast.success('Teks struk disimpan.'); onSaved?.() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan teks struk.') }
    finally { setBusy(false) }
  }

  return <div className={stacked ? 'space-y-5' : 'grid gap-6 lg:grid-cols-[minmax(0,32rem)_minmax(0,22rem)] lg:items-start'}>
    <form onSubmit={save} className="grid gap-4">
      <div className="space-y-2">
        <Label htmlFor="receipt-header">Teks pembuka</Label>
        <Textarea id="receipt-header" name="header" rows={3} maxLength={300} value={header} onChange={(e) => setHeader(e.target.value)} placeholder="mis. Cabang Pusat&#10;Telp. 0812-3456-7890" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="receipt-footer">Teks penutup</Label>
        <Textarea id="receipt-footer" name="footer" rows={3} maxLength={300} value={footer} onChange={(e) => setFooter(e.target.value)} placeholder="mis. Terima kasih atas kunjungan Anda!" />
      </div>
      <div><Button type="submit" className={stacked ? 'w-full' : undefined} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan teks struk'}</Button></div>
    </form>
    <ReceiptPreview outlet={outlet} header={header} footer={footer} />
  </div>
}

/** Text printed above and below every receipt of this outlet. Receipts already issued keep the text they were issued with. */
export default function ReceiptPanel({ outletId, hideHeading = false, stacked = false, onSaved }: { outletId: number; hideHeading?: boolean; stacked?: boolean; onSaved?: () => void }) {
  const url = `/api/resto/outlets/${outletId}`
  const outlet = useQuery<{ outlet: OutletDetail }>({ queryKey: [url] })
  const o = outlet.data?.outlet
  return <section className="space-y-3" aria-labelledby={hideHeading ? undefined : 'receipt-title'}>
    <div className="space-y-1">
      {!hideHeading && <h2 id="receipt-title" className="text-lg font-semibold">Identitas struk</h2>}
      <p className="text-sm text-muted-foreground">Nama dan alamat outlet dicetak otomatis. Tambahkan teks pembuka dan penutup di bawah ini.</p>
    </div>
    {outlet.isPending && <Skeleton className="h-32 w-full" />}
    {outlet.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>}
    {o && <ReceiptForm key={`${o.receiptHeader}\u0000${o.receiptFooter}`} outlet={o} url={url} stacked={stacked} onSaved={onSaved} />}
  </section>
}
