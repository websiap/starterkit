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

/** Text printed above and below every receipt of this outlet. Receipts already issued keep the text they were issued with. */
export default function ReceiptPanel({ outletId }: { outletId: number }) {
  const url = `/api/resto/outlets/${outletId}`
  const outlet = useQuery<{ outlet: OutletDetail }>({ queryKey: [url] })
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try { await request(`${url}/receipt`, 'PUT', { header: data.get('header'), footer: data.get('footer') }); toast.success('Teks struk disimpan.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan teks struk.') }
    finally { setBusy(false) }
  }
  const o = outlet.data?.outlet
  return <section className="space-y-3" aria-labelledby="receipt-title">
    <div className="space-y-1"><h2 id="receipt-title" className="text-lg font-semibold">Identitas struk</h2><p className="text-sm text-muted-foreground">Nama dan alamat outlet dicetak otomatis. Tambahkan teks pembuka dan penutup di bawah ini.</p></div>
    {outlet.isPending && <Skeleton className="h-32 w-full" />}
    {outlet.isError && <Alert variant="destructive" role="alert"><AlertDescription>{outlet.error.message}</AlertDescription></Alert>}
    {o && <form key={`${o.receiptHeader}\u0000${o.receiptFooter}`} onSubmit={save} className="grid max-w-xl gap-4">
      <div className="space-y-2"><Label htmlFor="receipt-header">Teks pembuka</Label><Textarea id="receipt-header" name="header" rows={3} maxLength={300} defaultValue={o.receiptHeader} /></div>
      <div className="space-y-2"><Label htmlFor="receipt-footer">Teks penutup</Label><Textarea id="receipt-footer" name="footer" rows={3} maxLength={300} defaultValue={o.receiptFooter} /></div>
      <div><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan teks struk'}</Button></div>
    </form>}
  </section>
}
