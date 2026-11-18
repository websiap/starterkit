/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, PlugZap, Settings } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

type Status = { ready: boolean; merchant_code: string; mode: string; qris_method: string; transfer_instructions: boolean }

/** `/admin/pembayaran`: whether buyers can pay, and a live test of the Duitku credentials. */
export default function Payments() {
  const { data, error } = useQuery<Status>({ queryKey: ['/api/admin/pembayaran'] })
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true); setTest(null)
    try { setTest(await request<{ ok: boolean; message: string }>('/api/admin/pembayaran/uji', 'POST')) }
    catch (failure) { setTest({ ok: false, message: (failure as Error).message }) }
    finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <PageHeader title="Pembayaran" description="Cara pembeli membayar tiket berbayar. Kredensial diisi di Pengaturan, bagian Pembayaran."
      actions={<Button variant="outline" asChild><Link to="/admin/settings"><Settings />Ubah di Pengaturan</Link></Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    {data && <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Duitku</h2><Badge variant={data.ready ? 'success' : 'warning'}>{data.ready ? 'Siap' : 'Belum diatur'}</Badge></div>
        <p className="text-sm text-muted-foreground">QRIS, virtual account bank, dan e-wallet. Pesanan lunas otomatis lewat callback Duitku.</p>
        {data.ready && <dl className="grid grid-cols-2 gap-2 text-sm"><dt className="text-muted-foreground">Merchant</dt><dd className="font-mono">{data.merchant_code}</dd><dt className="text-muted-foreground">Mode</dt><dd>{data.mode === 'sandbox' ? 'Sandbox' : 'Produksi'}</dd><dt className="text-muted-foreground">Metode QRIS</dt><dd className="font-mono">{data.qris_method}</dd></dl>}
        <p className="text-xs text-muted-foreground">URL callback untuk proyek Duitku: <span className="font-mono">{location.origin}/api/webhook/duitku</span></p>
        <Button variant="outline" disabled={busy || !data.ready} onClick={() => void run()}><PlugZap />Uji koneksi</Button>
        {test && <p className={`flex items-start gap-2 text-sm ${test.ok ? 'text-success' : 'text-destructive'}`}>{test.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" />}{test.message}</p>}
      </section>
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Transfer manual</h2><Badge variant={data.transfer_instructions ? 'success' : 'secondary'}>{data.transfer_instructions ? 'Instruksi bawaan ada' : 'Tanpa instruksi bawaan'}</Badge></div>
        <p className="text-sm text-muted-foreground">Dibuka per acara di Pengaturan acara, bagian Pembayaran. Pembeli mendapat tiket bertanda belum lunas; Anda menandai lunas dari dasbor acara setelah uang masuk.</p>
      </section>
    </div>}
  </div>
}
