/** @jsxImportSource react */
// Pelanggan > Afiliasi > Komisi (`/admin/affiliate/commission`): state-filtered list with trigger-maintained counts,
// buyer name/region visible ONLY with `order.view`, and permanent refusal dialog (`affiliate.manage`).
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  COMMISSION_STATE_LABELS,
  type CommissionItemView,
  type CommissionState,
} from '@/features/shopkit/affiliate-contract'
import { rupiah } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { allowed } from '../access-client'
import { Field, Select } from './fields'
import { ExportMenu } from './ExportMenu'
import { AdminLink } from './RequireAccess'
import { AFFILIATE_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/commissions'
type ListRes = {
  items: CommissionItemView[]
  total: number
  counts: Record<CommissionState, number>
  page: number
  pageSize: number
}

export function CommissionList() {
  const qc = useQueryClient()
  const [state, setState] = useState('all')
  const [affCode, setAffCode] = useState('')
  const [page, setPage] = useState(1)
  const [refusing, setRefusing] = useState<CommissionItemView | null>(null)
  const canManage = allowed('affiliate.manage')

  const params = new URLSearchParams({
    state,
    page: String(page),
    ...(affCode.trim() ? { affiliate: affCode.trim().toUpperCase() } : {}),
  })
  const { data, isLoading, error } = useQuery<ListRes>({ queryKey: [`${API}?${params}`] })
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const allCount = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0

  const badgeVariant = (s: CommissionState) =>
    s === 'ready' || s === 'paid' ? 'default' : s === 'cancelled' ? 'secondary' : 'outline'

  return <div className="space-y-6">
    <PageHeader title="Afiliasi" description="Komisi order afiliasi dan riwayat status." actions={<ExportMenu files={[{ kind: 'affiliate_transactions', label: 'Transaksi Afiliasi' }]} />} />
    <SectionNav links={AFFILIATE_LINKS} label="Afiliasi" />

    <div className="flex flex-col gap-3 sm:flex-row">
      <Input
        placeholder="Filter kode afiliasi…"
        value={affCode}
        onChange={(e) => { setAffCode(e.target.value.toUpperCase()); setPage(1) }}
        className="font-mono uppercase placeholder:font-sans placeholder:normal-case sm:max-w-xs"
      />
      <div className="sm:w-64">
        <Select
          id="comm-state"
          aria-label="Status komisi"
          value={state}
          onChange={(v) => { setState(v); setPage(1) }}
          options={[
            { value: 'all', label: `Semua (${allCount})` },
            ...(Object.entries(COMMISSION_STATE_LABELS) as [CommissionState, string][]).map(([value, label]) => ({
              value,
              label: `${label} (${data?.counts[value] ?? 0})`,
            })),
          ]}
        />
      </div>
    </div>

    {error ? <p className="text-sm text-destructive">{error.message}</p>
      : isLoading || !data ? <div className="grid place-items-center py-12 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.items.length === 0 ? <EmptyState title="Belum ada komisi" description="Komisi muncul otomatis saat ada order lewat link atau kupon afiliasi." />
      : <>
        <ul className="divide-y rounded-xl border bg-card">
          {data.items.map((item) => <li key={item.orderId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <AdminLink className="font-mono font-semibold hover:text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(item.orderNumber)}`}>#{item.orderNumber}</AdminLink>
                <Badge variant={badgeVariant(item.state)}>{COMMISSION_STATE_LABELS[item.state]}</Badge>
              </div>
              <p className="wrap-anywhere text-sm">
                <span className="font-mono text-xs">{item.affiliateCode}</span>
                {' · '}
                {item.affiliateName ?? 'Akun pelanggan dihapus'}
                {' · '}
                {item.source === 'coupon' ? `Kupon ${item.couponCode ?? ''}`.trim() : 'Link'}
              </p>
              {item.buyerName !== undefined && <p className="wrap-anywhere text-xs text-muted-foreground">
                Pembeli: {item.buyerName}{item.buyerRegion ? ` · ${item.buyerRegion}` : ''}
              </p>}
              <p className="text-xs text-muted-foreground tabular-nums">
                Net {rupiah(item.net)} × {String(item.rate).replace('.', ',')}%{item.readyDay ? ` · siap ${item.readyDay}` : ''}
              </p>
              {item.cancelReason && <p className="wrap-anywhere text-xs text-muted-foreground">Alasan: {item.cancelReason}</p>}
              {item.adjustedAfterPayout && <p className="text-xs text-amber-700 dark:text-amber-300">Direfund setelah dicairkan (dipotong dari pencairan berikutnya).</p>}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
              <span className="font-semibold tabular-nums">{rupiah(item.amount)}</span>
              {canManage && (item.state === 'waiting_payment' || item.state === 'pending') && (
                <Button size="sm" variant="outline" onClick={() => setRefusing(item)}>Tolak</Button>
              )}
            </div>
          </li>)}
        </ul>

        {totalPages > 1 && <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>Halaman {data.page} dari {totalPages} ({data.total} komisi)</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft />Sebelumnya</Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Berikutnya<ChevronRight /></Button>
          </div>
        </div>}
      </>}

    {refusing && <RefuseDialog
      item={refusing}
      onClose={() => setRefusing(null)}
      onDone={() => { setRefusing(null); void qc.invalidateQueries({ queryKey: [] }) }}
    />}
  </div>
}

function RefuseDialog({ item, onClose, onDone }: { item: CommissionItemView; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(undefined)
    try {
      await request(`${API}/${item.orderId}/refuse`, 'POST', { reason })
      toast.success('Komisi ditolak.')
      onDone()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      setError(fields?.reason ?? (failure instanceof Error ? failure.message : 'Gagal menolak komisi.'))
      if (failure instanceof RequestError && failure.status === 409) onDone()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Tolak Komisi #{item.orderNumber}</DialogTitle>
        <DialogDescription>Komisi akan menjadi Batal permanen (Rp0) dan tidak bisa diaktifkan lagi.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field
          id="comm-refuse-reason"
          label="Alasan penolakan"
          error={error}
          hint="5–200 karakter. Alasan ini dibaca afiliasi. Jangan tulis nama atau kontak pembeli."
        >
          <Textarea
            id="comm-refuse-reason"
            className="field-sizing-fixed"
            rows={3}
            maxLength={200}
            value={reason}
            onChange={(e) => { setReason(e.target.value); setError(undefined) }}
            aria-invalid={!!error || undefined}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" variant="destructive" disabled={busy}>{busy ? 'Menyimpan…' : 'Tolak Komisi'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
