/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { INVOICE_RULES, type InvoiceDetail, type InvoiceRow } from '@/features/gb/invoices/contract'
import { INVOICE_STATUS, IDLE_MS, InvoiceSheet, LIVE_MS, SAFETY_MS } from '@/features/gb/invoices/app/InvoiceSheet'
import type { Merchant } from '@/features/gb/merchants/contract'
import { MerchantFrame } from '@/features/gb/merchants/app/MerchantFrame'
import { dateTime, errorText, rupiah } from '@/features/gb/merchants/app/format'
import { setupReady, type GobizSetup } from '@/features/gb/gobiz/contract'
import { CodeTabs, HowTo } from '@/features/gb/guide/app/CodeTabs'
import { createAndPoll, moreCalls } from '@/features/gb/guide/snippets'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { isLiveConnected, useLiveConnected } from '@/features/gb/live/app/live'

export const INVOICE_FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: Object.entries(INVOICE_STATUS).map(([value, { label }]) => ({ value, label })) },
  { id: 'source', title: 'Asal', options: [{ value: 'api', label: 'API' }, { value: 'dashboard', label: 'Manual' }] },
]

const INVOICE_FACET_IDS = INVOICE_FACETS.map((facet) => facet.id)

/** Payments are matched on the server: follow pending rows closely, and still pick up new API invoices. */
export const invoiceRefresh = (page: { items: { status: string }[] } | undefined) =>
  isLiveConnected() ? SAFETY_MS : page?.items.some((invoice) => invoice.status === 'pending') ? LIVE_MS : IDLE_MS

export function InvoiceCard({ invoice, merchant, onOpen }: { invoice: InvoiceRow; merchant?: { id: string; name: string }; onOpen: () => void }) {
  return <div className="space-y-3 p-4">
    <button type="button" onClick={onOpen} className="block w-full min-w-0 text-left">
      <span className="block break-words text-sm font-medium hover:text-primary hover:underline">{invoice.label || <span className="text-muted-foreground">Tanpa label</span>}</span>
      <span className="block break-all font-mono text-xs text-muted-foreground">{invoice.id}</span>
    </button>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-base font-semibold tabular-nums">{rupiah.format(invoice.total)}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{rupiah.format(invoice.base_amount)} + kode {invoice.unique_code}</p>
      </div>
      <div className="flex flex-wrap justify-end gap-1">
        <Badge variant={INVOICE_STATUS[invoice.status].variant}>{INVOICE_STATUS[invoice.status].label}</Badge>
        {invoice.created_via === 'dashboard' && <Badge variant="secondary">Manual</Badge>}
      </div>
    </div>
    <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      {merchant && <div className="contents">
        <dt className="min-w-0 text-xs text-muted-foreground">Merchant</dt>
        <dd className="min-w-0 break-words"><Link className="hover:underline" to={`/admin/merchants/${merchant.id}/invoices`}>{merchant.name}</Link></dd>
      </div>}
      <div className="contents">
        <dt className="min-w-0 text-xs text-muted-foreground">Dibuat</dt>
        <dd className="min-w-0 break-words text-muted-foreground">{dateTime.format(invoice.created_at)}</dd>
      </div>
      <div className="contents">
        <dt className="min-w-0 text-xs text-muted-foreground">Lunas / berlaku sampai</dt>
        <dd className="min-w-0 break-words text-muted-foreground">{invoice.paid_at ? dateTime.format(invoice.paid_at) : invoice.status === 'pending' ? `s.d. ${dateTime.format(invoice.expires_at)}` : '—'}</dd>
      </div>
    </dl>
  </div>
}

/** `/admin/merchants/:id/invoices`. Invoices come from the merchant's server (API) or are made here by hand. */
export default function InvoiceListRoute() {
  return <MerchantFrame>{(merchant) => <InvoiceList merchant={merchant} />}</MerchantFrame>
}

function InvoiceList({ merchant }: { merchant: Merchant }) {
  const table = useDataTable<InvoiceRow>({
    endpoint: `/api/admin/merchants/${merchant.id}/invoices`, facets: INVOICE_FACET_IDS, defaultSort: '-created_at', refresh: invoiceRefresh,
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

    <DataTable table={table} columns={columns} facets={INVOICE_FACETS} rowKey={(invoice) => invoice.id} searchPlaceholder="Cari label…" empty="Belum ada tagihan. Buat tagihan manual, atau buat lewat API."
      mobileCards={(invoice) => <InvoiceCard invoice={invoice} onOpen={() => setOpen(invoice.id)} />} />
    {creating && <ManualInvoice merchant={merchant} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpen(id) }} />}
    <InvoiceSheet merchantId={merchant.id} id={open} onClose={() => setOpen(null)} />
  </div>
}

/** Whether this list updates the moment something changes, or by periodic checks. */
export function LiveBadge() {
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

