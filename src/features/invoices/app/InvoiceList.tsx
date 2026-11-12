/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Ban, Check, Copy, Download, ExternalLink, Plus } from 'lucide-react'
import { INVOICE_RULES, type InvoiceDetail, type InvoiceRow, type InvoiceStatus } from '@/features/invoices/contract'
import type { Merchant } from '@/features/merchants/contract'
import { MerchantFrame } from '@/features/merchants/app/MerchantFrame'
import { dateTime, errorText, rupiah } from '@/features/merchants/app/format'
import { setupReady, type GobizSetup } from '@/features/gobiz/contract'
import { CodeTabs, HowTo } from '@/features/guide/app/CodeTabs'
import { createAndPoll, moreCalls } from '@/features/guide/snippets'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { isLiveConnected, useLiveConnected } from '@/features/live/app/live'

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  pending: { label: 'Menunggu', variant: 'outline' },
  paid: { label: 'Lunas', variant: 'default' },
  expired: { label: 'Kedaluwarsa', variant: 'secondary' },
  cancelled: { label: 'Dibatalkan', variant: 'secondary' },
}

const FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: Object.entries(INVOICE_STATUS).map(([value, { label }]) => ({ value, label })) },
  { id: 'source', title: 'Asal', options: [{ value: 'api', label: 'API' }, { value: 'dashboard', label: 'Manual' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

/**
 * Fallback polling when the live socket is down: while a shown invoice is pending, about the bridge's own poll
 * interval; otherwise slower, so new API invoices still appear. With the socket up, only a slow safety net.
 */
const LIVE_MS = 5_000
const IDLE_MS = 30_000
const SAFETY_MS = 60_000

const payLink = (id: string) => `${location.origin}/bayar/${id}`

/** `/admin/merchants/:id/invoices`. Invoices come from the merchant's server (API) or are made here by hand. */
export default function InvoiceListRoute() {
  return <MerchantFrame>{(merchant) => <InvoiceList merchant={merchant} />}</MerchantFrame>
}

function InvoiceList({ merchant }: { merchant: Merchant }) {
  const table = useDataTable<InvoiceRow>({
    endpoint: `/api/admin/merchants/${merchant.id}/invoices`, facets: FACET_IDS, defaultSort: '-created_at',
    // Payments are matched on the server: follow pending rows closely, and still pick up new API invoices.
    refresh: (page) => isLiveConnected() ? SAFETY_MS : page?.items.some((invoice) => invoice.status === 'pending') ? LIVE_MS : IDLE_MS,
  })
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const { data: setup } = useQuery<GobizSetup>({ queryKey: ['/api/admin/gobiz'] })
  const canBill = merchant.active && setupReady(setup)

  const columns: Column<InvoiceRow>[] = [
    { id: 'label', header: 'Label', className: 'max-w-64', cell: (invoice) => <button type="button" onClick={() => setOpen(invoice.id)} className="block min-w-0 max-w-full text-left">
      <span className="block truncate font-medium hover:text-primary hover:underline">{invoice.label || <span className="text-muted-foreground">Tanpa label</span>}</span>
      <span className="block truncate font-mono text-xs text-muted-foreground">{invoice.id}</span>
    </button> },
    { id: 'total', header: 'Nominal', sortable: true, cell: (invoice) => <div><p className="font-medium tabular-nums">{rupiah.format(invoice.total)}</p><p className="text-xs text-muted-foreground tabular-nums">{rupiah.format(invoice.base_amount)} + kode {invoice.unique_code}</p></div> },
    { id: 'status', header: 'Status', sortable: true, cell: (invoice) => <div className="flex flex-wrap gap-1"><Badge variant={INVOICE_STATUS[invoice.status].variant}>{INVOICE_STATUS[invoice.status].label}</Badge>{invoice.created_via === 'dashboard' && <Badge variant="secondary">Manual</Badge>}</div> },
    { id: 'created_at', header: 'Dibuat', sortable: true, cell: (invoice) => <span className="text-muted-foreground">{dateTime.format(invoice.created_at)}</span> },
    { id: 'paid_at', header: 'Lunas / berlaku sampai', cell: (invoice) => <span className="text-muted-foreground">{invoice.paid_at ? dateTime.format(invoice.paid_at) : invoice.status === 'pending' ? `s.d. ${dateTime.format(invoice.expires_at)}` : '—'}</span> },
  ]

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-2xl space-y-1">
        <p className="text-sm text-muted-foreground">Tagihan dibuat server Anda lewat API, atau manual dari sini untuk dikirim ke pembeli. Status lunas tercatat sendiri saat pembayaran cocok.</p>
        <LiveBadge />
      </div>
      <Button onClick={() => setCreating(true)} disabled={!canBill} title={canBill ? undefined : 'Sambungkan GoBiz dan isi QRIS dulu'}><Plus />Tagihan manual</Button>
    </div>
    {!canBill && <Alert><AlertDescription>{merchant.active ? <>Untuk membuat tagihan, sambungkan GoBiz dan isi QRIS di <Link className="underline" to="/admin/connection">Koneksi GoBiz</Link>.</> : 'Merchant nonaktif. Aktifkan di tab Umum untuk membuat tagihan.'}</AlertDescription></Alert>}

    <HowTo title="Buat & pantau tagihan lewat API">
      <p className="text-muted-foreground">Server Anda membuat tagihan, menampilkan <code>qr_payload</code> sebagai kode QR, lalu menunggu callback <code>invoice.paid</code>. Bila server tidak bisa menerima callback, cek status berkala seperti di bawah. API key dan secret dibuat di tab <Link className="underline" to={`/admin/merchants/${merchant.id}`}>Umum</Link>.</p>
      <CodeTabs title="Buat & pantau" code={(language) => createAndPoll(language, { origin: location.origin })} />
      <CodeTabs title="Panggilan lain (pakai fungsi bridge di atas)" code={(language) => moreCalls(language)} />
      <p className="text-xs text-muted-foreground">Aturan nominal, kode unik, dan daftar error: <a className="underline" href="/panduan#tagihan" target="_blank" rel="noreferrer">panduan lengkap</a>.</p>
    </HowTo>

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(invoice) => invoice.id} searchPlaceholder="Cari label…" empty="Belum ada tagihan. Buat tagihan manual, atau buat lewat API." />
    {creating && <ManualInvoice merchant={merchant} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpen(id) }} />}
    <InvoiceSheet merchant={merchant} id={open} onClose={() => setOpen(null)} />
  </div>
}

/** Whether this list updates the moment something changes, or by periodic checks. */
function LiveBadge() {
  const live = useLiveConnected()
  return <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
    <span className={cn('size-2 rounded-full', live ? 'bg-emerald-500' : 'bg-amber-500')} aria-hidden />
    {live ? 'Live: berubah begitu ada pembayaran.' : 'Memperbarui berkala; menyambung ulang…'}
  </p>
}

function ManualInvoice({ merchant, onClose, onCreated }: { merchant: Merchant; onClose: () => void; onCreated: (id: string) => void }) {
  const [amount, setAmount] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const value = Number(amount.replace(/\D/g, ''))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { onCreated((await request<InvoiceDetail>(`/api/admin/merchants/${merchant.id}/invoices`, 'POST', { amount: value, label })).id) }
    catch (error) { setError(errorText(error, 'Gagal membuat tagihan.')); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="grid gap-4">
        <DialogHeader><DialogTitle>Tagihan manual</DialogTitle><DialogDescription>Untuk penjualan di luar website, misalnya lewat WhatsApp. Pembeli membayar lewat QR atau link bayar. Tagihan manual tidak mengirim callback ke server Anda.</DialogDescription></DialogHeader>
        <fieldset disabled={busy} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="manual-amount">Nominal (Rp)</Label>
            <Input id="manual-amount" autoFocus required inputMode="numeric" placeholder="86.500" value={amount ? value.toLocaleString('id-ID') : ''} onChange={(event) => setAmount(event.target.value)} />
            <p className="text-xs text-muted-foreground">Minimal Rp{INVOICE_RULES.minAmount.toLocaleString('id-ID')}. Pembeli membayar nominal ini ditambah kode unik {INVOICE_RULES.codeMin}–{INVOICE_RULES.codeMin + INVOICE_RULES.codeCount - 1} rupiah, supaya pembayarannya bisa dikenali. Berlaku {INVOICE_RULES.ttlMs / 60_000} menit.</p>
          </div>
          <div className="grid gap-2"><Label htmlFor="manual-label">Label (opsional)</Label><Input id="manual-label" maxLength={INVOICE_RULES.labelMax} placeholder="Misal: Kopi 2 gelas, Bu Ani" value={label} onChange={(event) => setLabel(event.target.value)} /></div>
        </fieldset>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy || value < INVOICE_RULES.minAmount}>{busy ? 'Membuat…' : 'Buat tagihan'}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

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
function InvoiceSheet({ merchant, id, onClose }: { merchant: Merchant; id: string | null; onClose: () => void }) {
  const { data: invoice, error } = useQuery<InvoiceDetail>({
    queryKey: [`/api/admin/merchants/${merchant.id}/invoices/${id}`], enabled: id !== null,
    refetchInterval: (query) => query.state.data?.status === 'pending' ? (isLiveConnected() ? SAFETY_MS : LIVE_MS) : false,
  })
  const [asking, setAsking] = useState(false)
  async function cancel() {
    try { await request(`/api/admin/merchants/${merchant.id}/invoices/${id}/cancel`, 'POST'); toast.success('Tagihan dibatalkan.') }
    catch (error) { toast.error(errorText(error, 'Gagal membatalkan.')) }
  }
  const manual = invoice?.created_via === 'dashboard'
  const pending = invoice?.status === 'pending'

  return <Sheet open={id !== null} onOpenChange={(open) => { if (!open) onClose() }}>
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
