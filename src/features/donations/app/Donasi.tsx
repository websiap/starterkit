/** @jsxImportSource react */
// The team's donation queue (DESIGN §4.5, the "donasi" tab of the staff prototype): every donation, for every team
// account. Settling is the one audited path to "paid": a confirmation takes the bank reference it was matched against;
// a reversal (administrators only) must say why. The donor's proofs open inline; each opening is logged server-side.
import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Eye, MessageCircle, Search, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import type { StaffDonation, StaffDonationDetail } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request, type Workspace } from '@/ui/shared'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const rp = (value: string, currency: 'IDR' | 'MYR') => displayAmount(BigInt(value), currency)

const STATUS: Record<StaffDonation['status'], { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  pending: { label: 'Menunggu', variant: 'secondary' },
  expired: { label: 'Kedaluwarsa', variant: 'outline' },
  paid: { label: 'Lunas', variant: 'default' },
  reversed: { label: 'Dibatalkan', variant: 'destructive' },
}
const TABS = [
  { key: 'open', label: 'Menunggu' },
  { key: 'paid', label: 'Lunas' },
  { key: 'expired', label: 'Kedaluwarsa' },
  { key: 'reversed', label: 'Dibatalkan' },
] as const
const KEY = ['/api/operasional/donasi']

function ProofLinks({ donation }: { donation: StaffDonationDetail }) {
  if (!donation.proofs.length) return <p className="text-sm text-muted-foreground">Belum ada bukti atau laporan dari donatur.</p>
  return <ul className="space-y-1.5">
    {donation.proofs.map(proof => <li key={proof.id} className="text-sm">
      {proof.path
        ? <a className="inline-flex items-center gap-1 underline underline-offset-2" href={proof.path} target="_blank" rel="noreferrer"><Eye className="size-3.5" />Bukti berkas #{proof.id}</a>
        : <span className="text-muted-foreground">Laporan tanpa berkas</span>}
      <span className="text-muted-foreground"> · {when.format(proof.createdAt)} · {proof.source === 'cs' ? 'petugas' : 'donatur'}</span>
      {proof.note && <span className="block text-muted-foreground">“{proof.note}”</span>}
    </li>)}
  </ul>
}

/** A `wa.me` link to the donor with a message to start from: a payment reminder while the donation waits, a thank-you
 *  with the public receipt once it is paid. Opening it sends nothing; the CS edits and sends from their own WhatsApp. */
function whatsappLink(donation: StaffDonationDetail): string {
  const amount = rp(donation.payable, donation.currency)
  const text = donation.status === 'paid'
    ? `Terima kasih, ${donation.donorName}. Donasi Anda sebesar ${amount} untuk ${donation.campaignTitle} sudah kami terima. Kuitansi: ${location.origin}/kuitansi/${donation.invoice}`
    : `Halo ${donation.donorName}, terima kasih sudah berdonasi untuk ${donation.campaignTitle}. Donasi ${donation.invoice} sebesar ${amount} masih menunggu pembayaran. Bila sudah transfer, balas pesan ini dengan bukti transfernya.`
  return `https://wa.me/${donation.whatsapp}?text=${encodeURIComponent(text)}`
}

function Detail({ id }: { id: number }) {
  const { user } = useOutletContext<Workspace>()
  const client = useQueryClient()
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const { data, error, isLoading } = useQuery<{ donation: StaffDonationDetail }>({
    queryKey: [...KEY, id],
    queryFn: () => request<{ donation: StaffDonationDetail }>(`/api/operasional/donasi/${id}`, 'GET'),
  })
  if (isLoading) return <Skeleton className="h-40 w-full" />
  if (error || !data) return <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>
  const donation = data.donation
  const settle = async (action: 'confirm' | 'reverse') => {
    if (action === 'reverse' && !window.confirm(`Batalkan pembayaran ${donation.invoice}? Uang yang sudah masuk harus dikembalikan, dan alasannya wajib.`)) return
    setBusy(true)
    try {
      await request(`/api/operasional/donasi/${id}`, 'POST', {
        action,
        ...(action === 'confirm' && reference.trim() ? { reference: reference.trim() } : {}),
        ...(action === 'reverse' ? { reason: reason.trim() } : {}),
      })
      toast.success(action === 'confirm' ? `${donation.invoice} ditandai lunas.` : `${donation.invoice} dibatalkan.`)
      setReference(''); setReason('')
      void client.invalidateQueries({ queryKey: KEY })
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal.') } finally { setBusy(false) }
  }
  const canSettle = donation.status === 'pending' || donation.status === 'expired'
  return <div className="space-y-4 border-t pt-4">
    <div className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
      {donation.items.map((item, index) => <p key={index} className="tabular-nums">{item.label} — {item.qty} × {rp(item.unit, donation.currency)} = {rp(item.total, donation.currency)}</p>)}
      {donation.answers.map(answer => <p key={answer.label}><span className="text-muted-foreground">{answer.label}:</span> {answer.value}</p>)}
      {donation.prayer && <p className="sm:col-span-2"><span className="text-muted-foreground">Doa:</span> “{donation.prayer}”</p>}
    </div>
    <div>
      <p className="mb-1 text-sm font-medium">Bukti &amp; laporan donatur</p>
      <ProofLinks donation={donation} />
    </div>
    {donation.events.length > 0 && <div>
      <p className="mb-1 text-sm font-medium">Catatan uang</p>
      <ul className="space-y-1 text-sm">
        {donation.events.map(event => <li key={event.id} className="tabular-nums">
          {event.kind === 'receipt' ? '+' : ''}{rp(event.amount, donation.currency)} · {event.kind === 'receipt' ? 'penerimaan' : 'pembatalan'} · {when.format(event.createdAt)} · {event.actorName}
          {event.reference && <span className="text-muted-foreground"> · ref {event.reference}</span>}
          {event.reason && <span className="block text-muted-foreground">Alasan: {event.reason}</span>}
        </li>)}
      </ul>
    </div>}
    <Button asChild variant="outline" size="sm">
      <a href={whatsappLink(donation)} target="_blank" rel="noopener noreferrer"><MessageCircle />Kirim WhatsApp ke donatur</a>
    </Button>
    {canSettle && <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
      <div className="space-y-1.5">
        <Label htmlFor={`ref-${id}`}>Referensi transfer (opsional)</Label>
        <Input id={`ref-${id}`} value={reference} onChange={event => setReference(event.target.value)} maxLength={120}
          placeholder="mis. BCA 12/03 mutasi 250.003" disabled={busy} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => void settle('confirm')}><Check />Tandai lunas</Button>
      </div>
      {donation.status === 'expired' && <p className="text-xs text-muted-foreground">Donasi ini sudah kedaluwarsa; konfirmasi tetap bisa, dan pencatatannya ditandai untuk diperiksa.</p>}
    </div>}
    {donation.status === 'paid' && user.role === 'admin' && <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
      <div className="space-y-1.5">
        <Label htmlFor={`reason-${id}`}>Alasan pembatalan (wajib)</Label>
        <Input id={`reason-${id}`} value={reason} onChange={event => setReason(event.target.value)} maxLength={500}
          placeholder="mis. donor minta kembalikan dana" disabled={busy} />
      </div>
      <Button type="button" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => void settle('reverse')}><Undo2 />Batalkan pembayaran</Button>
    </div>}
  </div>
}

function Row({ donation }: { donation: StaffDonation }) {
  const [open, setOpen] = useState(false)
  return <Card className="gap-0 py-0">
    <CardContent className="py-3.5">
      <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 text-left" onClick={() => setOpen(value => !value)}
        aria-expanded={open}>
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate font-medium">{donation.donorName}{donation.anonim && <span className="ml-1 text-xs text-muted-foreground">(tampil sebagai Hamba Allah)</span>}</p>
          <p className="truncate text-sm text-muted-foreground">{donation.invoice} · {donation.campaignTitle} · {when.format(donation.createdAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <p className="font-semibold tabular-nums">{rp(donation.payable, donation.currency)}</p>
          <Badge variant={STATUS[donation.status].variant}>{STATUS[donation.status].label}</Badge>
          {donation.proofs > 0 && <Badge variant="outline">{donation.proofs} bukti</Badge>}
          <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {open && <div className="mt-3"><Detail id={donation.id} /></div>}
    </CardContent>
  </Card>
}

/** The queue itself: status tabs, search, and — on the operations page — a campaign filter. A campaign's workspace
 *  passes `campaignId` and gets the same queue fixed to that campaign. */
export function DonationQueue({ campaignId }: { campaignId?: number }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('open')
  const [campaign, setCampaign] = useState('all')
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { const timer = setTimeout(() => setSearch(typed.trim()), 300); return () => clearTimeout(timer) }, [typed])
  const params = new URLSearchParams({ status: tab })
  const fixed = campaignId ?? (campaign === 'all' ? null : Number(campaign))
  if (fixed) params.set('kampanye', String(fixed))
  if (search) params.set('q', search)
  const { data, error, isLoading } = useQuery<{ donations: StaffDonation[] }>({
    queryKey: [...KEY, tab, fixed, search],
    queryFn: () => request<{ donations: StaffDonation[] }>(`/api/operasional/donasi?${params.toString()}`, 'GET'),
  })
  const options = useQuery<{ campaigns?: { id: number; title: string }[] }>({
    queryKey: [...KEY, 'opsi'],
    queryFn: () => request<{ campaigns?: { id: number; title: string }[] }>('/api/operasional/donasi?status=open&opsi=1', 'GET'),
    enabled: campaignId === undefined,
  })
  const donations = data?.donations ?? []
  // A workspace's own campaign is the page's scope, not a filter the user chose.
  const filtered = campaign !== 'all' || !!search
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status donasi">
        {TABS.map(entry => <Button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key}
          variant={tab === entry.key ? 'default' : 'outline'} size="sm" onClick={() => setTab(entry.key)}>{entry.label}</Button>)}
      </div>
      <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={typed} onChange={event => setTyped(event.target.value)} placeholder="Cari invoice, nama, atau nomor…"
            aria-label="Cari donasi" className="pl-8" />
        </div>
        {campaignId === undefined && <Select value={campaign} onValueChange={setCampaign}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Kampanye"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua kampanye</SelectItem>
            {(options.data?.campaigns ?? []).map(item => <SelectItem key={item.id} value={String(item.id)}>{item.title}</SelectItem>)}
          </SelectContent>
        </Select>}
      </div>
    </div>
    {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}
    {isLoading && <Skeleton className="h-24 w-full" />}
    {!isLoading && !error && !donations.length && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
      {filtered ? 'Tidak ada donasi yang cocok dengan pencarian atau filter ini.' : 'Tidak ada donasi pada status ini.'}</p>}
    {donations.length === 200 && <p className="text-xs text-muted-foreground">Menampilkan 200 donasi terbaru. Persempit dengan pencarian atau filter kampanye.</p>}
    <div className="space-y-2">{donations.map(donation => <Row key={donation.id} donation={donation} />)}</div>
  </div>
}

export default function Donasi() {
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Donasi masuk</h1>
      <p className="text-sm text-muted-foreground">Cocokkan transfer dengan nomor invoice dan jumlahnya, lalu tandai lunas. Bukti dari donatur tidak mengubah status — hanya petugas yang bisa menandai lunas.</p>
    </div>
    <DonationQueue />
  </div>
}
