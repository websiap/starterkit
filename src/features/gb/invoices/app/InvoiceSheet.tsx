/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Ban, Check, Copy, Download, ExternalLink } from 'lucide-react'
import type { InvoiceDetail, InvoiceStatus } from '@/features/gb/invoices/contract'
import { dateTime, errorText, rupiah } from '@/features/gb/merchants/app/format'
import { CodeTabs, HowTo } from '@/features/gb/guide/app/CodeTabs'
import { moreCalls } from '@/features/gb/guide/snippets'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { request } from '@/ui/shared'
import { isLiveConnected } from '@/features/gb/live/app/live'

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  pending: { label: 'Menunggu', variant: 'outline' },
  paid: { label: 'Lunas', variant: 'default' },
  expired: { label: 'Kedaluwarsa', variant: 'secondary' },
  cancelled: { label: 'Dibatalkan', variant: 'secondary' },
}

/**
 * Fallback polling when the live socket is down: while a shown invoice is pending, about the bridge's own poll
 * interval; otherwise slower, so new API invoices still appear. With the socket up, only a slow safety net.
 */
export const LIVE_MS = 5_000
export const IDLE_MS = 30_000
export const SAFETY_MS = 60_000

const payLink = (id: string) => `${location.origin}/bayar/${id}`

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500) }
    catch { toast.error('Gagal menyalin.') }
  }
  return <div className="grid gap-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    <div className="flex gap-2"><input readOnly value={value} onFocus={(event) => event.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-md border bg-muted/40 px-2 font-mono text-xs" /><Button type="button" variant="outline" size="sm" onClick={copy} aria-label={`Salin ${label}`}>{copied ? <Check /> : <Copy />}</Button></div>
  </div>
}

/** One invoice: live status while pending, the QR and pay link for manual invoices, cancel, and the API call for it. */
export function InvoiceSheet({ merchantId, id, onClose }: { merchantId: string | null; id: string | null; onClose: () => void }) {
  const { data: invoice, error } = useQuery<InvoiceDetail>({
    queryKey: [`/api/admin/merchants/${merchantId}/invoices/${id}`], enabled: id !== null && merchantId !== null,
    refetchInterval: (query) => query.state.data?.status === 'pending' ? (isLiveConnected() ? SAFETY_MS : LIVE_MS) : false,
  })
  const [asking, setAsking] = useState(false)
  async function cancel() {
    try { await request(`/api/admin/merchants/${merchantId}/invoices/${id}/cancel`, 'POST'); toast.success('Tagihan dibatalkan.') }
    catch (error) { toast.error(errorText(error, 'Gagal membatalkan.')) }
  }
  const manual = invoice?.created_via === 'dashboard'
  const pending = invoice?.status === 'pending'

  return <Sheet open={id !== null && merchantId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-md">
      <SheetHeader>
        <SheetTitle>{invoice ? invoice.label || 'Tagihan tanpa label' : 'Tagihan'}</SheetTitle>
        <SheetDescription className="font-mono text-xs">{id}</SheetDescription>
      </SheetHeader>
      <div className="grid gap-5 px-4 pb-6 text-sm">
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
        {!invoice && !error && <p role="status" className="text-muted-foreground">Memuat…</p>}
        {invoice && <>
          <div className="grid gap-1">
            <p className="text-3xl font-semibold tabular-nums">{rupiah.format(invoice.total)}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{rupiah.format(invoice.base_amount)} + kode unik {invoice.unique_code}</p>
            <div className="mt-1 flex flex-wrap gap-1"><Badge variant={INVOICE_STATUS[invoice.status].variant}>{INVOICE_STATUS[invoice.status].label}</Badge><Badge variant="secondary">{manual ? 'Manual' : 'API'}</Badge></div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-muted-foreground">
            <dt>Dibuat</dt><dd>{dateTime.format(invoice.created_at)}</dd>
            {invoice.paid_at ? <><dt>Lunas</dt><dd>{dateTime.format(invoice.paid_at)}</dd></> : <><dt>Berlaku s.d.</dt><dd>{dateTime.format(invoice.expires_at)}</dd></>}
            {invoice.matched_tx_id && <><dt>Transaksi GoBiz</dt><dd className="font-mono text-xs break-all">{invoice.matched_tx_id}</dd></>}
          </dl>
          {pending && <p className="text-xs text-muted-foreground" role="status">Status diperbarui sendiri tiap beberapa detik.</p>}

          {manual && pending && <div className="grid gap-3 rounded-lg border p-3">
            <img src={`/bayar/${invoice.id}/qr.png`} alt={`QRIS ${rupiah.format(invoice.total)}`} className="mx-auto w-56 rounded bg-white [image-rendering:pixelated]" />
            <CopyField label="Link bayar untuk pembeli" value={payLink(invoice.id)} />
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><a href={payLink(invoice.id)} target="_blank" rel="noreferrer"><ExternalLink />Buka halaman bayar</a></Button>
              <Button asChild variant="outline" size="sm"><a href={`/bayar/${invoice.id}/qr.png`} download={`qris-${invoice.id}.png`}><Download />Unduh QR</a></Button>
            </div>
            <p className="text-xs text-muted-foreground">Kirim link ke pembeli lewat WhatsApp, atau tunjukkan QR ini. Halaman bayar ikut berubah saat lunas.</p>
          </div>}
          {!manual && pending && <CopyField label="qr_payload (teks QRIS yang ditampilkan server Anda)" value={invoice.qr_payload} />}

          {pending && <Button variant="outline" onClick={() => setAsking(true)}><Ban />Batalkan tagihan</Button>}

          <HowTo title="Cek tagihan ini lewat API">
            <CodeTabs code={(language) => moreCalls(language, invoice.id)} />
            <p className="text-xs text-muted-foreground">Memakai fungsi <code>bridge</code> dari panel "Buat &amp; pantau tagihan lewat API".</p>
          </HowTo>
        </>}
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Batalkan tagihan ini?</AlertDialogTitle><AlertDialogDescription>QR dan link bayarnya berhenti berlaku. Bila pembeli tetap membayar setelah dibatalkan, pembayarannya tidak tercatat di sini; cek di GoBiz.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Kembali</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void cancel()}>Batalkan tagihan</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SheetContent>
  </Sheet>
}
