/** @jsxImportSource react */
// Pelanggan > Penukaran Hadiah (`/admin/customer/redemption`): filter by status, search, 20/page, detail sheet,
// and Setujui / Tolak / Selesai actions (full bank number & address ONLY for point.redeem).
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRevalidator, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { allowed, refreshAccess } from '../access-client'
import { formatNumber } from '../format'
import type { RedemptionStatus, RedemptionView } from '../rewards'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { ExportMenu } from './ExportMenu'
import { REDEMPTION_ACTIONS_FOR, REDEMPTION_FILTER_TABS, REDEMPTION_STATUS_LABELS, REQUIRES_LABELS } from './points-ui'
import { CUSTOMER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/redemptions'
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

type ListResponse = { items: RedemptionView[]; total: number; page: number; pageSize: number }

export default function RedemptionList() {
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') ?? '') as '' | RedemptionStatus
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1)
  const initialQ = params.get('q') ?? ''
  const [searchInput, setSearchInput] = useState(initialQ)
  const [selected, setSelected] = useState<string | null>(() => params.get('code') || null)

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput === (params.get('q') ?? '')) return
      const next = new URLSearchParams(params)
      if (searchInput.trim()) next.set('q', searchInput.trim())
      else next.delete('q')
      next.delete('page')
      setParams(next, { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput, params, setParams])

  const query = new URLSearchParams()
  if (status) query.set('status', status)
  if (params.get('q')) query.set('q', params.get('q')!)
  query.set('page', String(page))

  const { data, error, refetch } = useQuery<ListResponse>({ queryKey: [`${API}?${query.toString()}`] })
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  function setStatus(nextStatus: '' | RedemptionStatus) {
    const next = new URLSearchParams(params)
    if (nextStatus) next.set('status', nextStatus)
    else next.delete('status')
    next.delete('page')
    setParams(next, { replace: true })
  }

  function setPage(nextPage: number) {
    const next = new URLSearchParams(params)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setParams(next, { replace: true })
  }

  return <div className="space-y-6">
    <PageHeader title="Penukaran Hadiah" description="Tinjau dan proses permintaan penukaran poin pelanggan."
      actions={<ExportMenu files={[{ kind: 'redemptions', label: 'Penukaran Hadiah' }]} />} />
    <SectionNav links={CUSTOMER_LINKS} label="Pelanggan" />

    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div role="tablist" aria-label="Status penukaran" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {REDEMPTION_FILTER_TABS.map((t) => <Button key={t.value} role="tab" aria-selected={status === t.value} size="sm" className="shrink-0"
          variant={status === t.value ? 'secondary' : 'ghost'} onClick={() => setStatus(t.value)}>{t.label}</Button>)}
      </div>
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Cari kode, nama, hadiah…" className="pl-8" aria-label="Cari penukaran" />
      </div>
    </div>

    {error ? <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <div className="grid place-items-center py-12 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.items.length === 0 ? <EmptyState title="Belum ada permintaan penukaran" description="Permintaan dari pelanggan akan tampil di sini." />
      : <div className="space-y-4">
        <ul className="divide-y rounded-xl border bg-card">
          {data.items.map((item) => <li key={item.code}>
            <button type="button" onClick={() => setSelected(item.code)}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/50">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium tabular-nums">{item.code}</span>
                  <StatusBadge status={item.status} />
                </div>
                <p className="truncate">{item.rewardName} <span className="text-muted-foreground">× {formatNumber(item.qty)}</span></p>
                <p className="wrap-anywhere text-xs text-muted-foreground">
                  {item.customerName || 'Pelanggan telah dihapus'} · {time.format(new Date(item.createdAt))}
                  {item.bankNumber && <span className="block sm:inline"><span className="hidden sm:inline"> · </span>{item.bankName ?? 'Bank'} {item.bankNumber}</span>}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{formatNumber(item.pointsTotal)} poin</span>
            </button>
          </li>)}
        </ul>
        {totalPages > 1 && <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground tabular-nums">Halaman {page} dari {totalPages} ({formatNumber(data.total)} permintaan)</span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft />Sebelumnya</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Berikutnya<ChevronRight /></Button>
          </div>
        </div>}
      </div>}

    <RedemptionSheet code={selected} onClose={() => setSelected(null)} onChanged={() => void refetch()} />
  </div>
}

function StatusBadge({ status }: { status: RedemptionStatus }) {
  const variant = status === 'done' ? 'default' : status === 'rejected' ? 'destructive' : status === 'cancelled' ? 'secondary' : status === 'approved' ? 'outline' : 'secondary'
  return <Badge variant={variant} className={status === 'cancelled' ? 'text-muted-foreground' : undefined}>{REDEMPTION_STATUS_LABELS[status]}</Badge>
}

function RedemptionSheet({ code, onClose, onChanged }: { code: string | null; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient()
  const revalidator = useRevalidator()
  const [dialog, setDialog] = useState<'approve' | 'done' | 'reject' | null>(null)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState('')
  const { data, error, refetch } = useQuery<RedemptionView>({ queryKey: [`${API}/${code}`], enabled: !!code, gcTime: 0 })

  const canRedeem = allowed('point.redeem')
  const actions = data && canRedeem ? REDEMPTION_ACTIONS_FOR[data.status] : []

  async function act(action: 'approve' | 'done' | 'reject') {
    if (!data) return
    setFieldError('')
    try {
      const body = action === 'approve'
        ? { action: 'approve', seenStatus: data.status }
        : action === 'done'
          ? { action: 'done', note, seenStatus: data.status }
          : { action: 'reject', reason, seenStatus: data.status }
      await request(`${API}/${data.code}`, 'POST', body)
      toast.success(action === 'approve' ? 'Penukaran disetujui.' : action === 'done' ? 'Penukaran selesai.' : 'Penukaran ditolak.')
      setNote(''); setReason(''); setFieldError('')
      await Promise.all([qc.invalidateQueries(), refreshAccess()])
      revalidator.revalidate()
      onChanged()
      void refetch()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields?.reason || fields?.note) setFieldError(fields.reason ?? fields.note ?? '')
      if (failure instanceof RequestError && failure.status === 409) void refetch()
      throw failure
    }
  }

  return <Sheet open={code !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-lg">
      {code && <div className="flex h-full min-h-0 min-w-0 flex-col">
        <SheetHeader className="min-w-0 border-b pr-14">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{code}</span>
            {data && <StatusBadge status={data.status} />}
          </SheetTitle>
          <SheetDescription className="wrap-anywhere">{data ? `${data.rewardName} × ${formatNumber(data.qty)}` : 'Memuat rincian…'}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto p-4 text-sm">
          {error ? <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
            : !data ? <div className="grid place-items-center py-12 text-muted-foreground"><Loader2 className="animate-spin" /></div>
            : <>
              <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3">
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Pelanggan</dt><dd className="wrap-anywhere font-medium">
                  {data.customerCode && allowed('customer.view')
                    ? <Link className="hover:text-primary hover:underline" to={`/admin/customer/${data.customerCode}/detail`}>{data.customerName}</Link>
                    : data.customerName || 'Pelanggan telah dihapus'}
                </dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Total poin</dt><dd className="font-semibold tabular-nums">{formatNumber(data.pointsTotal)} poin</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Hadiah</dt><dd className="wrap-anywhere">{data.rewardName} × {formatNumber(data.qty)}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Jadwal</dt><dd className="wrap-anywhere">{data.windowName ?? 'Kapan saja'}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Dibuat</dt><dd>{time.format(new Date(data.createdAt))}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted-foreground">Data yang diminta</dt><dd>{REQUIRES_LABELS[data.requires]}</dd></div>
              </dl>

              {data.requires !== 'none' && <section className="min-w-0 space-y-2 rounded-lg border p-3">
                <h3 className="font-medium">Data penerima</h3>
                {!canRedeem ? <p className="wrap-anywhere text-muted-foreground">
                  {data.bankNumber && <span className="mb-1 block font-medium text-foreground">{data.bankName ?? 'Bank'} · {data.bankNumber}</span>}
                  Nomor rekening lengkap, nama pemilik, dan alamat hanya tampil untuk staf dengan akses Proses penukaran hadiah.
                </p> : data.requires === 'bank' ? (data.bankNumber ? <div className="min-w-0 space-y-0.5">
                  <p className="wrap-anywhere font-medium">{data.bankName}</p>
                  <p className="wrap-anywhere tabular-nums">{data.bankNumber}</p>
                  <p className="wrap-anywhere text-muted-foreground">a.n. {data.bankOwner}</p>
                </div> : <p className="text-muted-foreground">Data rekening sudah dihapus bersama data pelanggan.</p>)
                  : data.address ? <div className="min-w-0 space-y-0.5">
                    <p className="wrap-anywhere font-medium">{data.address.name}{data.address.phone && ` · ${data.address.phone}`}</p>
                    <p className="wrap-anywhere">{data.address.address}</p>
                    <p className="wrap-anywhere text-muted-foreground">{data.address.region}{data.address.postalCode && ` ${data.address.postalCode}`}</p>
                  </div> : <p className="text-muted-foreground">Alamat sudah dihapus bersama data pelanggan.</p>}
              </section>}

              {data.rejectReason && <Alert variant="destructive"><AlertDescription className="min-w-0"><p className="wrap-anywhere"><span className="font-medium">Alasan ditolak:</span> {data.rejectReason}</p></AlertDescription></Alert>}
              {data.note && <div className="min-w-0 rounded-lg border p-3"><p className="text-xs text-muted-foreground">Catatan penyelesaian</p><p className="mt-1 wrap-anywhere whitespace-pre-line">{data.note}</p></div>}
              {data.voidedPoints > 0 && <p className="text-xs text-muted-foreground">{formatNumber(data.voidedPoints)} poin hangus karena periode sudah ditutup saat dibatalkan.</p>}

              {actions.length > 0 && <div className="flex flex-wrap gap-2 border-t pt-4">
                {actions.includes('approve') && <Button onClick={() => setDialog('approve')}>Setujui</Button>}
                {actions.includes('done') && <Button onClick={() => { setNote(''); setFieldError(''); setDialog('done') }}>Selesai</Button>}
                {actions.includes('reject') && <Button variant="destructive" onClick={() => { setReason(''); setFieldError(''); setDialog('reject') }}>Tolak</Button>}
              </div>}
            </>}
        </div>
      </div>}
    </SheetContent>

    <ConfirmDialog open={dialog === 'approve'} onOpenChange={(open) => { if (!open) setDialog(null) }}
      title="Setujui penukaran ini?" confirmLabel="Setujui"
      description="Pelanggan akan diberi tahu bahwa penukaran disetujui dan sedang diproses."
      onConfirm={() => act('approve')} />

    <ConfirmDialog open={dialog === 'done'} onOpenChange={(open) => { if (!open) setDialog(null) }}
      title="Tandai penukaran selesai?" confirmLabel="Selesai"
      description="Pastikan hadiah sudah dikirim atau dana sudah ditransfer sebelum menyelesaikan."
      onConfirm={() => act('done')}>
      <div className="space-y-1.5">
        <Label htmlFor="rd-note">Catatan untuk pelanggan (opsional)</Label>
        <Textarea id="rd-note" className="field-sizing-fixed" rows={2} maxLength={300} placeholder="mis. Nomor resi atau keterangan transfer" value={note} onChange={(e) => { setNote(e.target.value); setFieldError('') }} />
        {fieldError && <p className="text-xs text-destructive">{fieldError}</p>}
      </div>
    </ConfirmDialog>

    <ConfirmDialog open={dialog === 'reject'} onOpenChange={(open) => { if (!open) setDialog(null) }} destructive
      title="Tolak penukaran ini?" confirmLabel="Tolak Penukaran"
      description="Poin pelanggan dan stok hadiah (jika dibatasi) dikembalikan."
      onConfirm={async () => {
        if (reason.trim().length < 5) { setFieldError('Isi alasan (5 sampai 200 karakter).'); throw new Error('Isi alasan penolakan minimal 5 karakter.') }
        await act('reject')
      }}>
      <div className="space-y-1.5">
        <Label htmlFor="rd-reason">Alasan penolakan</Label>
        <Textarea id="rd-reason" className="field-sizing-fixed" rows={3} maxLength={200} value={reason} onChange={(e) => { setReason(e.target.value); setFieldError('') }} />
        {fieldError ? <p className="text-xs text-destructive">{fieldError}</p> : <p className="text-xs text-muted-foreground">Minimal 5 karakter. Alasan dikirim ke pelanggan.</p>}
      </div>
    </ConfirmDialog>
  </Sheet>
}
