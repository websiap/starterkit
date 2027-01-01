/** @jsxImportSource react */
// Pelanggan > Afiliasi > Pencairan (`/admin/affiliate/payout`): payable candidates up to last day of last month,
// Tandai Dibayar (optional Potongan pajak (Rp), per affiliate) / Masukkan ke Saldo, history, and Batalkan Pencairan.
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  AFFILIATE_PAYOUT_BATCH_MAX,
  formatPayoutMonths,
  formatShortDate,
  PAYOUT_STATUS_LABELS,
  type AffiliatePayoutCandidateView,
  type AffiliatePayoutView,
  type PayoutIneligibleReason,
} from '@/features/shopkit/affiliate-contract'
import { rupiah } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { Field, Select } from './fields'
import { ExportMenu } from './ExportMenu'
import { NumberInput } from './NumberInput'
import { AFFILIATE_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/affiliate-payouts'

type PreviewRes = {
  items: AffiliatePayoutCandidateView[]
  total: number
  today: string
  cutoffDay: string
  balanceEnabled: boolean
  minPayout: number
  page: number
  pageSize: number
}
type HistoryRes = {
  items: AffiliatePayoutView[]
  total: number
  page: number
  pageSize: number
}

const INELIGIBLE_LABELS: Record<PayoutIneligibleReason, string> = {
  below_min: 'Belum mencapai pembayaran minimal',
  balance_off: 'Saldo Pelanggan sedang nonaktif',
  no_customer: 'Akun pelanggan sudah dihapus',
  no_bank: 'Data rekening belum lengkap',
}

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

export function PayoutList() {
  const qc = useQueryClient()
  const [candPage, setCandPage] = useState(1)
  const [histPage, setHistPage] = useState(1)
  const [histStatus, setHistStatus] = useState('all')
  const [selected, setSelected] = useState<Record<number, boolean>>({})
  const [taxes, setTaxes] = useState<Record<number, number | null>>({})
  const [paidDate, setPaidDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [payKey, setPayKey] = useState(() => `pay-${crypto.randomUUID().slice(0, 16)}`)
  const [cancelling, setCancelling] = useState<AffiliatePayoutView | null>(null)

  const { data: preview, isLoading: loadingPrev, error: prevErr } = useQuery<PreviewRes>({ queryKey: [`${API}/preview?page=${candPage}`] })
  const effectivePaidDate = paidDate || preview?.today || todayIso()
  const maxDate = preview?.today || todayIso()
  const histParams = new URLSearchParams({ status: histStatus, page: String(histPage) })
  const { data: history, isLoading: loadingHist, error: histErr } = useQuery<HistoryRes>({ queryKey: [`${API}?${histParams}`] })

  const eligibleOnPage = (preview?.items ?? []).filter((i) => i.eligible)
  const chosen = eligibleOnPage.filter((i) => selected[i.affiliateId])
  const allChosen = eligibleOnPage.length > 0 && chosen.length === eligibleOnPage.length

  const refresh = () => {
    setSelected({})
    setTaxes({})
    setPayKey(`pay-${crypto.randomUUID().slice(0, 16)}`)
    void qc.invalidateQueries({ queryKey: [] })
  }

  async function submitBatch(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current || chosen.length === 0) return
    if (chosen.length > AFFILIATE_PAYOUT_BATCH_MAX) {
      toast.error(`Maksimal ${AFFILIATE_PAYOUT_BATCH_MAX} afiliasi per pencairan sekaligus.`)
      return
    }
    busyRef.current = true
    setBusy(true)
    try {
      const res = await request<{ results: { affiliateId: number; code: string; ok: boolean; error?: string }[] }>(API, 'POST', {
        items: chosen.map((c) => ({
          affiliateId: c.affiliateId,
          seenAmount: c.payableAmount,
          taxAmount: c.payoutMethod === 'bank' ? (taxes[c.affiliateId] ?? 0) : 0,
          seenMethod: c.payoutMethod,
          ...(c.payoutMethod === 'bank'
            ? { seenBankName: c.bankName ?? '', seenBankNumber: c.bankNumber ?? '', seenBankOwner: c.bankOwner ?? '' }
            : {}),
        })),
        paidDate: effectivePaidDate,
        note,
        idempotencyKey: payKey,
      })
      const okCount = res.results.filter((r) => r.ok).length
      const fails = res.results.filter((r) => !r.ok)
      if (okCount > 0) toast.success(`${okCount} pencairan berhasil disimpan.`)
      for (const f of fails) toast.error(`${f.code || `#${f.affiliateId}`}: ${f.error ?? 'Gagal mencairkan.'}`)
      // P6: always reload list & history even when all failed.
      refresh()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      const msg = fields ? Object.values(fields)[0] : (failure instanceof Error ? failure.message : 'Gagal menyimpan pencairan.')
      toast.error(msg)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const candPages = preview ? Math.max(1, Math.ceil(preview.total / preview.pageSize)) : 1
  const histPages = history ? Math.max(1, Math.ceil(history.total / history.pageSize)) : 1

  return <div className="space-y-6">
    <PageHeader title="Afiliasi" description="Pencairan komisi sampai akhir bulan lalu dan riwayat pembayaran." actions={<ExportMenu files={[{ kind: 'affiliate_payouts', label: 'Pencairan Afiliasi' }]} />} />
    <SectionNav links={AFFILIATE_LINKS} label="Afiliasi" />

    <Card>
      <CardHeader>
        <CardTitle>Siap Dicairkan</CardTitle>
        <CardDescription>
          {preview ? `Hingga ${formatShortDate(preview.cutoffDay)} · Pembayaran minimal ${rupiah(preview.minPayout)}.` : 'Memuat komisi yang siap dicairkan…'}
          {' '}Aplikasi tidak menghitung atau menyarankan nominal pajak.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {prevErr ? <p className="text-sm text-destructive">{prevErr.message}</p>
          : loadingPrev || !preview ? <div className="grid place-items-center py-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>
          : preview.items.length === 0 ? <EmptyState title="Belum ada komisi siap dicairkan" description="Komisi yang siap sampai akhir bulan lalu akan muncul di sini." />
          : <form className="space-y-4" onSubmit={(e) => void submitBatch(e)}>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                id="payout-select-all"
                checked={allChosen}
                disabled={eligibleOnPage.length === 0}
                onCheckedChange={(v) => {
                  const next: Record<number, boolean> = {}
                  if (v === true) for (const c of eligibleOnPage.slice(0, AFFILIATE_PAYOUT_BATCH_MAX)) next[c.affiliateId] = true
                  setSelected(next)
                }}
              />
              <label htmlFor="payout-select-all" className="cursor-pointer">
                Pilih semua yang memenuhi syarat di halaman ini ({eligibleOnPage.length})
              </label>
            </div>

            <ul className="divide-y rounded-lg border">
              {preview.items.map((c) => {
                const isChecked = !!selected[c.affiliateId]
                const tax = c.payoutMethod === 'bank' ? (taxes[c.affiliateId] ?? 0) : 0
                const net = Math.max(0, c.payableAmount - tax)
                return <li key={c.affiliateId} className="space-y-2 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <Checkbox
                        id={`pay-${c.affiliateId}`}
                        checked={isChecked}
                        disabled={!c.eligible}
                        onCheckedChange={(v) => setSelected((prev) => ({ ...prev, [c.affiliateId]: v === true }))}
                        className="mt-1"
                      />
                      <div className="min-w-0 space-y-1">
                        <label htmlFor={`pay-${c.affiliateId}`} className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="font-mono text-sm">{c.code}</span>
                          <span className="wrap-anywhere">{c.name ?? 'Akun pelanggan dihapus'}</span>
                          <Badge variant={c.payoutMethod === 'balance' ? 'secondary' : 'outline'}>
                            {c.payoutMethod === 'balance' ? 'Saldo' : 'Transfer bank'}
                          </Badge>
                          {c.status === 'stopped' && <Badge variant="secondary">Dihentikan</Badge>}
                        </label>
                        {c.payoutMethod === 'bank' && c.bankNumber && (
                          <p className="wrap-anywhere text-xs text-muted-foreground">
                            {c.bankName} · <span className="font-mono">{c.bankNumber}</span> · a.n. {c.bankOwner}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Bulan: {formatPayoutMonths(c.months)}{c.orderCount > 0 ? ` · ${c.orderCount} order` : ''}
                          {c.holdbackAmount > 0 ? ` · ditahan bulan ini ${rupiah(c.holdbackAmount)}` : ''}
                        </p>
                        {c.reason && <p className="text-xs text-amber-700 dark:text-amber-300">{INELIGIBLE_LABELS[c.reason]}</p>}
                      </div>
                    </div>
                    <div className="shrink-0 text-left sm:text-right">
                      <p className="font-semibold tabular-nums">{rupiah(c.payableAmount)}</p>
                      {c.payoutMethod === 'bank' && tax > 0 && (
                        <p className="text-xs text-muted-foreground tabular-nums">Ditransfer: {rupiah(net)}</p>
                      )}
                    </div>
                  </div>
                  {isChecked && c.payoutMethod === 'bank' && (
                    <div className="pl-7 sm:max-w-xs">
                      <Field
                        id={`tax-${c.affiliateId}`}
                        label="Potongan pajak (Rp, opsional)"
                        hint="Kosongkan atau isi 0 bila tidak ada. Aplikasi tidak menghitung atau menyarankan pajak."
                      >
                        <NumberInput
                          id={`tax-${c.affiliateId}`}
                          value={taxes[c.affiliateId] ?? null}
                          onChange={(v) => setTaxes((prev) => ({ ...prev, [c.affiliateId]: v }))}
                        />
                      </Field>
                    </div>
                  )}
                </li>
              })}
            </ul>

            {candPages > 1 && <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Halaman {preview.page} dari {candPages} ({preview.total} afiliasi)</span>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={candPage <= 1} onClick={() => setCandPage((p) => p - 1)}><ChevronLeft />Sebelumnya</Button>
                <Button type="button" size="sm" variant="outline" disabled={candPage >= candPages} onClick={() => setCandPage((p) => p + 1)}>Berikutnya<ChevronRight /></Button>
              </div>
            </div>}

            {chosen.length > 0 && (
              <div className="grid gap-4 rounded-lg border bg-muted/30 p-4 sm:grid-cols-3">
                <Field id="payout-date" label="Tanggal pencairan">
                  <Input id="payout-date" type="date" max={maxDate} value={effectivePaidDate} onChange={(e) => setPaidDate(e.target.value)} />
                </Field>
                <Field id="payout-note" label="Catatan (opsional)" className="sm:col-span-2">
                  <Input id="payout-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: Batch transfer Januari" />
                </Field>
                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {chosen.length} afiliasi dipilih · Total komisi{' '}
                    <span className="font-semibold text-foreground">{rupiah(chosen.reduce((s, c) => s + c.payableAmount, 0))}</span>
                  </p>
                  <Button type="submit" disabled={busy}>
                    {busy ? <><Loader2 className="animate-spin" />Memproses…</> : chosen.every((c) => c.payoutMethod === 'balance') ? 'Masukkan ke Saldo' : 'Tandai Dibayar / Cairkan'}
                  </Button>
                </div>
              </div>
            )}
          </form>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Riwayat Pencairan</CardTitle>
          <CardDescription>Data rekening pada riwayat tetap tersimpan hingga akun pelanggan dihapus.</CardDescription>
        </div>
        <div className="sm:w-44">
          <Select id="payout-hist-status" aria-label="Status pencairan" value={histStatus} onChange={(v) => { setHistStatus(v); setHistPage(1) }} options={[
            { value: 'all', label: 'Semua status' },
            { value: 'paid', label: 'Dibayar' },
            { value: 'cancelled', label: 'Dibatalkan' },
          ]} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {histErr ? <p className="text-sm text-destructive">{histErr.message}</p>
          : loadingHist || !history ? <div className="grid place-items-center py-8 text-muted-foreground"><Loader2 className="animate-spin" /></div>
          : history.items.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Belum ada riwayat pencairan.</p>
          : <>
            <ul className="divide-y rounded-lg border">
              {history.items.map((p) => <li key={p.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{p.affiliateCode}</span>
                    <span className="wrap-anywhere text-sm">{p.affiliateName ?? 'Akun pelanggan dihapus'}</span>
                    <Badge variant={p.status === 'paid' ? 'default' : 'secondary'}>{PAYOUT_STATUS_LABELS[p.status]}</Badge>
                    <Badge variant="outline">{p.method === 'balance' ? 'Saldo' : 'Transfer bank'}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Tanggal {formatShortDate(p.paidDate)} · Bulan {formatPayoutMonths(p.months)}
                    {p.actor ? ` · oleh ${p.actor}` : ''}
                  </p>
                  {p.method === 'bank' && (
                    <p className="wrap-anywhere text-xs text-muted-foreground">
                      {p.bankNumber ? <>{p.bankName} · <span className="font-mono">{p.bankNumber}</span> · a.n. {p.bankOwner}</> : 'Data rekening dihapus'}
                    </p>
                  )}
                  {p.note && <p className="wrap-anywhere text-xs text-muted-foreground">Catatan: {p.note}</p>}
                  {p.cancelReason && <p className="wrap-anywhere text-xs text-destructive">Dibatalkan: {p.cancelReason}{p.cancelledBy ? ` (${p.cancelledBy})` : ''}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                  {p.taxAmount > 0 ? (
                    <div className="space-y-0.5 text-left text-xs tabular-nums sm:text-right">
                      <p>Komisi: <span className="font-medium">{rupiah(p.grossAmount)}</span></p>
                      <p className="text-muted-foreground">Potongan pajak: {rupiah(p.taxAmount)}</p>
                      <p className="font-semibold text-foreground">Ditransfer: {rupiah(p.netAmount)}</p>
                    </div>
                  ) : (
                    <span className="font-semibold tabular-nums">{rupiah(p.grossAmount)}</span>
                  )}
                  {p.status === 'paid' && (
                    <Button size="sm" variant="outline" onClick={() => setCancelling(p)}>Batalkan Pencairan</Button>
                  )}
                </div>
              </li>)}
            </ul>

            {histPages > 1 && <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Halaman {history.page} dari {histPages} ({history.total} pencairan)</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={histPage <= 1} onClick={() => setHistPage((p) => p - 1)}><ChevronLeft />Sebelumnya</Button>
                <Button size="sm" variant="outline" disabled={histPage >= histPages} onClick={() => setHistPage((p) => p + 1)}>Berikutnya<ChevronRight /></Button>
              </div>
            </div>}
          </>}
      </CardContent>
    </Card>

    {cancelling && <CancelPayoutDialog
      payout={cancelling}
      onClose={() => setCancelling(null)}
      onDone={() => { setCancelling(null); refresh() }}
    />}
  </div>
}

function CancelPayoutDialog({ payout, onClose, onDone }: { payout: AffiliatePayoutView; onClose: () => void; onDone: () => void }) {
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
      await request(`${API}/${payout.id}/cancel`, 'POST', { reason })
      toast.success('Pencairan dibatalkan.')
      onDone()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      setError(fields?.reason ?? (failure instanceof Error ? failure.message : 'Gagal membatalkan pencairan.'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="pr-8">Batalkan Pencairan {payout.affiliateCode}</DialogTitle>
        <DialogDescription>
          Komisi penuh {rupiah(payout.grossAmount)} akan dikembalikan ke saldo komisi afiliasi dan order kembali ke Siap Dicairkan.
          {payout.method === 'balance' ? ' Saldo pelanggan akan dipotong kembali jika masih cukup.' : ''}
        </DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field id="payout-cancel-reason" label="Alasan pembatalan" error={error} hint="5–200 karakter.">
          <Textarea
            id="payout-cancel-reason"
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
          <Button type="submit" variant="destructive" disabled={busy}>{busy ? 'Membatalkan…' : 'Batalkan Pencairan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
