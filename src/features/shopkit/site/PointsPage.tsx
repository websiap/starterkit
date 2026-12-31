/** @jsxImportSource react */
// Storefront customer loyalty page (`/akun/poin`): usable points per period, Tertunda, next point target,
// rewards catalog with redeem confirmation (idempotent), own requests (20/page) with cancel warning, and history (20/page).
import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImageOff, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { dateLabel, formatNumber, rupiah } from '../format'
import type { PointEntryKind } from '../ledger'
import { cleanBankNumber, missingPointsFor } from '../points-contract'
import { pointEntryKindLabel, REDEMPTION_STATUS_LABELS } from '../admin/points-ui'
import type { RedemptionStatus, StorePointsRequest, StorePointsReward, StorePointsView } from '../rewards'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const newIdemKey = () => typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `rd-${Date.now()}-${Math.random().toString(36).slice(2)}`

function periodHeading(p: { firstDay: string; usableUntil: string | null; running: boolean }) {
  if (p.usableUntil === null) return `Sejak ${dateLabel(p.firstDay)} (tidak hangus)`
  return `Periode ${p.firstDay.slice(0, 4)} · berlaku s.d. ${dateLabel(p.usableUntil)}`
}

function pendingNote(data: StorePointsView): string {
  if (data.when === 'paid') return 'masuk saat pesanan dibayar'
  if (data.waitDays > 0) return `masuk ${formatNumber(data.waitDays)} hari setelah pesanan sampai`
  return 'masuk saat pesanan sampai'
}

export function PointsPage({ initial }: { initial: StorePointsView }) {
  const [data, setData] = useState<StorePointsView>(initial)
  const [loadingPage, setLoadingPage] = useState(false)
  const [redeeming, setRedeeming] = useState<StorePointsReward | null>(null)
  const [converting, setConverting] = useState(false)
  const [cancelling, setCancelling] = useState<StorePointsRequest | null>(null)
  const [cancelError, setCancelError] = useState('')
  const [cancelBusy, setCancelBusy] = useState(false)

  async function reload(page = data.history.page, reqPage = data.requests.page) {
    setLoadingPage(true)
    try {
      const res = await fetch(`/api/shopkit/points?page=${page}&rpage=${reqPage}`, { cache: 'no-store' })
      if (res.status === 401) { location.href = `/akun/masuk?next=${encodeURIComponent('/akun/poin')}`; return }
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string }
        toast.error(err.error ?? 'Gagal memuat data poin.')
        return
      }
      const next = await res.json() as StorePointsView
      setData(next)
      const params = new URLSearchParams()
      if (next.history.page > 1) params.set('page', String(next.history.page))
      if (next.requests.page > 1) params.set('rpage', String(next.requests.page))
      const qs = params.toString()
      history.replaceState(null, '', `/akun/poin${qs ? `?${qs}` : ''}`)
    } catch {
      toast.error('Gagal terhubung. Periksa koneksi.')
    } finally {
      setLoadingPage(false)
    }
  }

  async function confirmCancel() {
    if (!cancelling || cancelBusy) return
    setCancelBusy(true); setCancelError('')
    try {
      const qs = `?seenVoidedPoints=${encodeURIComponent(String(cancelling.cancelVoidsPoints))}`
      const res = await fetch(`/api/shopkit/points/${encodeURIComponent(cancelling.code)}${qs}`, { method: 'DELETE' })
      const body = await res.json().catch(() => ({})) as { ok?: true; error?: string; voidedPoints?: number }
      if (res.status === 401) { location.href = `/akun/masuk?next=${encodeURIComponent('/akun/poin')}`; return }
      if (!res.ok || !body.ok) {
        await reload()
        if (res.status === 409 && typeof body.voidedPoints === 'number') {
          // Period closed after the dialog opened: update warning & ask customer to confirm again (R2).
          setCancelling({ ...cancelling, cancelVoidsPoints: body.voidedPoints })
          setCancelError(body.error ?? 'Jumlah poin yang hangus baru saja berubah. Periksa lagi sebelum membatalkan.')
          return
        }
        // Staff approved/rejected it meanwhile, request vanished, or points turned off: close & refresh (R2).
        toast.error(body.error ?? 'Gagal membatalkan penukaran.')
        setCancelling(null)
        return
      }
      toast.success(body.voidedPoints && body.voidedPoints > 0
        ? `Penukaran dibatalkan. ${formatNumber(body.voidedPoints)} poin hangus karena periodenya sudah ditutup.`
        : 'Penukaran dibatalkan. Poinmu sudah dikembalikan.')
      setCancelling(null)
      await reload()
    } catch {
      setCancelError('Gagal terhubung. Periksa koneksi.')
    } finally {
      setCancelBusy(false)
    }
  }

  const neg = data.balance < 0
  const showHistoryPeriod = data.periods.length > 1 || new Set(data.history.items.map((h) => h.period)).size > 1

  return <div className="space-y-6">
    {data.asStaff && <div role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
      {data.use === 'balance'
        ? 'Kamu sedang membuka halaman ini sebagai staf. Masuk dengan akun pelanggan sendiri untuk mengubah poin menjadi saldo.'
        : 'Kamu sedang membuka halaman ini sebagai staf. Nomor rekening dan alamat disembunyikan. Masuk dengan akun pelanggan sendiri untuk menukar hadiah atau membatalkan penukaran.'}
    </div>}

    {neg && <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
      Poinmu −{formatNumber(Math.abs(data.balance))}: {formatNumber(Math.abs(data.balance))} poin berikutnya menutup poin dari pesanan yang direfund.
    </div>}

    {data.expiringSoon && <div role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
      {formatNumber(data.expiringSoon.amount)} poin berlaku sampai {dateLabel(data.expiringSoon.usableUntil)}.{data.expiringSoon.redeemNote ? ` ${data.expiringSoon.redeemNote}` : ''}
    </div>}

    {/* Summary */}
    <section aria-label="Ringkasan poin" className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">Bisa dipakai</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(data.usable)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">poin</p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">Tertunda</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(data.pending)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{pendingNote(data)}</p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs text-muted-foreground">{neg ? 'Menutup minus' : 'Poin berikutnya'}</p>
        {!data.canEarn || data.nextPointIn === null ? <>
          <p className="mt-1 text-lg font-semibold">—</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Akunmu tidak mengumpulkan poin baru.</p>
        </> : <>
          <p className="mt-1 text-lg font-semibold tabular-nums">{rupiah(data.nextPointIn)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {neg
              ? `belanja lagi untuk menutup 1 dari ${formatNumber(Math.abs(data.balance))} poin minus`
              : 'belanja lagi untuk 1 poin berikutnya'}
          </p>
        </>}
      </div>
    </section>

    {/* Open periods */}
    {data.periods.length > 0 && <section className="space-y-2 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Rincian per periode</h2>
      <ul className="divide-y">
        {data.periods.map((p) => <li key={p.firstDay} className="flex items-start justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <span>{periodHeading(p)}</span>
              {p.running && <Badge variant="outline">Berjalan</Badge>}
            </p>
            {p.pending > 0 && <p className="text-xs text-muted-foreground">Tertunda: {formatNumber(p.pending)} poin</p>}
          </div>
          <span className="shrink-0 font-semibold tabular-nums">{formatNumber(p.balance)} poin</span>
        </li>)}
      </ul>
    </section>}

    {/* Convert to balance */}
    {data.use !== 'rewards' && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5 text-sm">
      <div className="min-w-0 space-y-1">
        <h2 className="font-semibold">Ubah poin jadi saldo</h2>
        <p className="text-muted-foreground">
          1 poin = {rupiah(data.pointValue)}.
          {data.autoBalance && data.balanceEnabled && ' Poin baru otomatis berubah menjadi saldo setelah siap dipakai.'}
          {!data.balanceEnabled && ' Fitur Saldo sedang nonaktif sementara. Poinmu tetap tersimpan.'}
        </p>
      </div>
      {!data.asStaff && data.balanceEnabled && <Button disabled={data.usable < 1 || loadingPage} onClick={() => setConverting(true)}>
        Ubah jadi saldo
      </Button>}
    </section>}

    {/* Schedule & limits */}
    {data.use !== 'balance' && <section className="space-y-1.5 rounded-xl border bg-card p-5 text-sm">
      <h2 className="font-semibold">Jadwal penukaran</h2>
      {data.yearLeft === 0
        ? <p className="text-muted-foreground">
            Batas penukaran tahun {data.limitYear} sudah tercapai.
            {data.nextRedeemDay && <> Kamu bisa menukar lagi mulai {dateLabel(data.nextRedeemDay)}.</>}
          </p>
        : data.scheduleMode === 'always'
          ? <p className="text-muted-foreground">Penukaran hadiah dibuka kapan saja selama stok tersedia.</p>
          : data.window
            ? <p>
              <span className="font-medium">{data.window.name}</span> dibuka {dateLabel(data.window.firstDay)} sampai {dateLabel(data.window.lastDay)}.
              {data.window.left === 0
                ? <span className="block text-muted-foreground">Kamu sudah menukar {formatNumber(data.window.used)} kali di jadwal ini.</span>
                : data.window.left !== null && <span className="block text-muted-foreground">Sisa kesempatanmu di jadwal ini: {formatNumber(data.window.left)} dari {formatNumber(data.window.maxPerCustomer ?? 0)} kali.</span>}
            </p>
            : data.nextWindow
              ? <p className="text-muted-foreground">Penukaran dibuka {dateLabel(data.nextWindow.firstDay)} sampai {dateLabel(data.nextWindow.lastDay)}.</p>
              : <p className="text-muted-foreground">Belum ada jadwal penukaran yang dibuka.</p>}
      {data.yearMax > 0 && data.yearLeft !== 0 && <p className="text-xs text-muted-foreground">
        Batas tahun {data.limitYear}: {formatNumber(data.yearUsed)} dari {formatNumber(data.yearMax)} penukaran
        {data.yearLeft !== null ? ` (sisa ${formatNumber(data.yearLeft)} kali).` : '.'}
      </p>}
    </section>}

    {/* Rewards */}
    {data.use !== 'balance' && <section className="space-y-3">
      <h2 className="text-lg font-semibold">Hadiah</h2>
      {data.rewards.length === 0
        ? <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Belum ada hadiah yang tersedia saat ini.</p>
        : <ul className="grid gap-4 sm:grid-cols-2">
          {data.rewards.map((r) => {
            const avail = r.availability
            const blockedText = !avail.canRedeem
              ? avail.reason === 'insufficient_points' && avail.missingPoints > 0
                ? `${avail.message} Kurang ${formatNumber(avail.missingPoints)} poin lagi.`
                : avail.message
              : null
            return <li key={r.id} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex min-w-0 items-start gap-3">
                {r.image ? <img src={`/media/${r.image}`} alt={r.name} className="size-16 shrink-0 rounded-md border object-cover" />
                  : <span className="grid size-16 shrink-0 place-items-center rounded-md border bg-muted text-muted-foreground"><ImageOff className="size-5" /></span>}
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="wrap-anywhere font-semibold leading-snug">{r.name}</h3>
                  <p className="text-sm font-medium text-primary tabular-nums">{formatNumber(r.points)} poin</p>
                  <p className="text-xs text-muted-foreground">
                    Stok: {r.stock === null ? 'Tersedia' : r.stock === 0 ? 'Habis' : formatNumber(r.stock)}
                  </p>
                </div>
              </div>
              {r.description && <p className="wrap-anywhere text-sm text-muted-foreground">{r.description}</p>}
              <div className="mt-auto space-y-2 pt-1">
                {blockedText && <p className="text-xs text-destructive">{blockedText}</p>}
                {!data.asStaff && <Button className="w-full" disabled={!avail.canRedeem || loadingPage} onClick={() => setRedeeming(r)}>
                  Tukar hadiah
                </Button>}
              </div>
            </li>
          })}
        </ul>}
    </section>}

    {/* Requests */}
    {(data.use !== 'balance' || data.requests.items.length > 0 || data.requests.page > 1) && <section className="space-y-3">
      <h2 className="text-lg font-semibold">Penukaran saya</h2>
      {data.requests.items.length === 0
        ? data.requests.page > 1
          ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5 text-sm">
            <p className="text-muted-foreground">Halaman penukaran ini kosong.</p>
            <Button variant="outline" size="sm" disabled={loadingPage} onClick={() => void reload(data.history.page, 1)}>Kembali ke halaman 1</Button>
          </div>
          : <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Belum ada permintaan penukaran.</p>
        : <div className="space-y-3">
          <ul className="divide-y rounded-xl border bg-card">
            {data.requests.items.map((req) => <li key={req.code} className="min-w-0 space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">{req.code}</span>
                  <RequestBadge status={req.status} />
                </div>
                <span className="font-semibold tabular-nums">{formatNumber(req.pointsTotal)} poin</span>
              </div>
              <p className="wrap-anywhere">{req.rewardName} <span className="text-muted-foreground">× {formatNumber(req.qty)}</span></p>
              <p className="wrap-anywhere text-xs text-muted-foreground">{time.format(new Date(req.createdAt))}{req.windowName && ` · ${req.windowName}`}</p>
              {req.requires === 'bank' && req.bankNumber && <p className="wrap-anywhere text-xs text-muted-foreground">
                {req.bankName} · {req.bankNumber}{req.bankOwner ? ` a.n. ${req.bankOwner}` : ''}
              </p>}
              {req.requires === 'address' && req.address && <p className="wrap-anywhere text-xs text-muted-foreground">
                Kirim ke: {req.address.name}, {req.address.address}{req.address.region ? `, ${req.address.region}` : ''}
              </p>}
              {req.rejectReason && <p className="wrap-anywhere text-xs text-destructive"><span className="font-medium">Alasan ditolak:</span> {req.rejectReason}</p>}
              {req.note && <p className="wrap-anywhere text-xs text-muted-foreground"><span className="font-medium text-foreground">Catatan:</span> {req.note}</p>}
              {req.voidedPoints > 0 && <p className="text-xs text-muted-foreground">{formatNumber(req.voidedPoints)} poin tidak kembali karena periodenya sudah ditutup.</p>}
              {req.canCancel && <div className="pt-1">
                <Button size="sm" variant="outline" onClick={() => { setCancelError(''); setCancelling(req) }}>Batalkan</Button>
              </div>}
            </li>)}
          </ul>
          {(data.requests.page > 1 || data.requests.hasMore) && <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground tabular-nums">Halaman {data.requests.page}</span>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" disabled={data.requests.page <= 1 || loadingPage} onClick={() => void reload(data.history.page, data.requests.page - 1)}><ChevronLeft />Sebelumnya</Button>
              <Button variant="outline" size="sm" disabled={!data.requests.hasMore || loadingPage} onClick={() => void reload(data.history.page, data.requests.page + 1)}>Berikutnya<ChevronRight /></Button>
            </div>
          </div>}
        </div>}
    </section>}

    {/* History */}
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Riwayat poin</h2>
      {data.history.items.length === 0
        ? data.history.page > 1
          ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-5 text-sm">
            <p className="text-muted-foreground">Halaman riwayat ini kosong.</p>
            <Button variant="outline" size="sm" disabled={loadingPage} onClick={() => void reload(1, data.requests.page)}>Kembali ke halaman 1</Button>
          </div>
          : <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Belum ada catatan poin.</p>
        : <div className="space-y-3">
          <ul className="divide-y rounded-xl border bg-card">
            {data.history.items.map((h) => <li key={h.id} className="flex flex-wrap items-start justify-between gap-2 p-4 text-sm">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-medium">
                  {h.balanceEntryId != null && h.convertedAmount != null
                    ? `Diubah jadi saldo ${rupiah(h.convertedAmount)}`
                    : pointEntryKindLabel(h, true)}
                  {h.orderNumber && <span className="text-muted-foreground"> · #{h.orderNumber}</span>}
                </p>
                {h.reason && !(h.balanceEntryId != null && h.reason === 'Diubah jadi saldo') && <p className="wrap-anywhere text-xs text-muted-foreground">{h.reason}</p>}
                <p className="text-xs text-muted-foreground">{time.format(new Date(h.at))}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className={h.delta > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-destructive'}>
                  {h.delta > 0 ? `+${formatNumber(h.delta)}` : formatNumber(h.delta)}
                </p>
                <p className="text-xs text-muted-foreground">{showHistoryPeriod && h.period ? `${h.period} · ` : ''}Sisa {formatNumber(h.after)} poin</p>
              </div>
            </li>)}
          </ul>
          {(data.history.page > 1 || data.history.hasMore) && <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground tabular-nums">Halaman {data.history.page}</span>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" disabled={data.history.page <= 1 || loadingPage} onClick={() => void reload(data.history.page - 1, data.requests.page)}><ChevronLeft />Sebelumnya</Button>
              <Button variant="outline" size="sm" disabled={!data.history.hasMore || loadingPage} onClick={() => void reload(data.history.page + 1, data.requests.page)}>Berikutnya<ChevronRight /></Button>
            </div>
          </div>}
        </div>}
    </section>

    {converting && <ConvertPointsDialog
      data={data}
      onClose={() => setConverting(false)}
      onRefresh={async () => {
        const res = await fetch(`/api/shopkit/points?page=${data.history.page}&rpage=${data.requests.page}`, { cache: 'no-store' })
        if (!res.ok) return null
        const fresh = await res.json() as StorePointsView
        setData(fresh)
        return fresh
      }}
      onDone={async (amount) => {
        setConverting(false)
        toast.success(`Berhasil diubah menjadi saldo ${rupiah(amount)}.`)
        await reload(1, data.requests.page)
      }}
    />}

    {redeeming && <RedeemDialog
      reward={redeeming}
      data={data}
      onClose={() => setRedeeming(null)}
      onRefresh={async () => {
        const res = await fetch(`/api/shopkit/points?page=${data.history.page}&rpage=${data.requests.page}`, { cache: 'no-store' })
        if (!res.ok) return null
        const fresh = await res.json() as StorePointsView
        setData(fresh)
        return fresh
      }}
      onDone={async (code) => {
        setRedeeming(null)
        toast.success(`Penukaran ${code} dikirim. Pantau statusnya di halaman ini.`)
        await reload(1, 1)
      }}
    />}

    <AlertDialog open={cancelling !== null} onOpenChange={(open) => { if (!cancelBusy && !open) { setCancelling(null); setCancelError('') } }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Batalkan penukaran {cancelling?.code}?</AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            {cancelError && <span role="alert" className="block rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-destructive">{cancelError}</span>}
            <span className="block">
              {cancelling && cancelling.cancelVoidsPoints > 0
                ? `Poin sebesar ${formatNumber(cancelling.cancelVoidsPoints)} berasal dari periode yang sudah ditutup dan tidak akan kembali (hangus) jika kamu membatalkan. Yakin ingin melanjutkan?`
                : 'Poinmu dan stok hadiah (jika dibatasi) akan dikembalikan.'}
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancelBusy}>Kembali</AlertDialogCancel>
          <Button variant="destructive" disabled={cancelBusy} onClick={() => void confirmCancel()}>
            {cancelBusy ? <><Loader2 className="animate-spin" />Membatalkan…</> : 'Ya, Batalkan'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}

function RequestBadge({ status }: { status: RedemptionStatus }) {
  const variant = status === 'done' ? 'default' : status === 'rejected' ? 'destructive' : status === 'cancelled' ? 'secondary' : status === 'approved' ? 'outline' : 'secondary'
  return <Badge variant={variant} className={status === 'cancelled' ? 'text-muted-foreground' : undefined}>{REDEMPTION_STATUS_LABELS[status]}</Badge>
}

function ConvertPointsDialog({ data, onClose, onRefresh, onDone }: {
  data: StorePointsView
  onClose: () => void
  onRefresh: () => Promise<StorePointsView | null>
  onDone: (amount: number) => Promise<void>
}) {
  const [ptsRaw, setPtsRaw] = useState(String(Math.max(1, data.usable)))
  const [seen, setSeen] = useState(data.usable)
  const [seenValue, setSeenValue] = useState(data.pointValue)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const idemRef = useRef(newIdemKey())
  const pts = /^\d+$/.test(ptsRaw.trim()) ? Number(ptsRaw.trim()) : 0
  const amount = pts * seenValue

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (pts < 1) { setError('Jumlah poin harus bilangan bulat minimal 1.'); return }
    if (pts > seen) { setError(`Poinmu yang bisa dipakai saat ini ${formatNumber(seen)} poin.`); return }
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/shopkit/points/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points: pts, seen, seenPointValue: seenValue, idempotencyKey: idemRef.current }),
      })
      const body = await res.json().catch(() => ({})) as { ok?: true; amount?: number; error?: string; errors?: Record<string, string> }
      if (res.status === 401) { location.href = `/akun/masuk?next=${encodeURIComponent('/akun/poin')}`; return }
      if (!res.ok || !body.ok) {
        idemRef.current = newIdemKey()
        if (res.status === 409) {
          const fresh = await onRefresh()
          if (fresh) { setSeen(fresh.usable); setSeenValue(fresh.pointValue) }
        }
        setError(body.errors ? Object.values(body.errors)[0] ?? 'Periksa isian.' : body.error ?? 'Gagal mengubah poin.')
        return
      }
      await onDone(body.amount ?? amount)
    } catch {
      setError('Gagal terhubung. Periksa koneksi.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!busy && !open) onClose() }}>
    <DialogContent>
      <DialogHeader className="pr-10">
        <DialogTitle>Ubah poin jadi saldo</DialogTitle>
        <DialogDescription>1 poin = {rupiah(seenValue)}. Poin yang masa berlakunya paling dekat dipakai lebih dulu.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <div className="space-y-1.5">
          <Label htmlFor="convert-pts">Jumlah poin (maks. {formatNumber(seen)})</Label>
          <Input id="convert-pts" inputMode="numeric" value={ptsRaw} onChange={(e) => { setPtsRaw(e.target.value); setError('') }} disabled={busy} />
          <p className="text-sm font-medium tabular-nums">Saldo yang didapat: {rupiah(amount)}</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy || seen < 1}>{busy ? <><Loader2 className="animate-spin" />Memproses…</> : 'Ubah jadi saldo'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function RedeemDialog({
  reward,
  data,
  onClose,
  onRefresh,
  onDone,
}: {
  reward: StorePointsReward
  data: StorePointsView
  onClose: () => void
  onRefresh: () => Promise<StorePointsView | null>
  onDone: (code: string) => Promise<void>
}) {
  const [qtyText, setQtyText] = useState('1')
  const [seen, setSeen] = useState(data.usable)
  const [currentReward, setCurrentReward] = useState(reward)
  const [addresses, setAddresses] = useState(data.addresses)
  const [blockedReason, setBlockedReason] = useState<string | null>(null)
  const [bankName, setBankName] = useState('')
  const [bankNumber, setBankNumber] = useState('')
  const [bankOwner, setBankOwner] = useState('')
  const [addressId, setAddressId] = useState<number | null>(data.addresses[0]?.id ?? null)
  const [confirmStep, setConfirmStep] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // One idempotency key per confirmed attempt (prevents double clicks and retries taking points twice).
  const idemKey = useRef(newIdemKey())
  const rotateKey = () => { idemKey.current = newIdemKey() }

  const trimmedQty = qtyText.trim()
  const qty = /^\d+$/.test(trimmedQty) ? Number(trimmedQty) : NaN
  const previewQty = Number.isInteger(qty) && qty >= 1 ? qty : 0
  const total = currentReward.points * previewQty
  const left = seen - total
  const notEnough = previewQty > 0 && total > seen
  const outOfStock = previewQty > 0 && currentReward.stock !== null && previewQty > currentReward.stock

  function validateInputs(): string | null {
    if (!Number.isInteger(qty) || qty < 1) return 'Jumlah harus bilangan bulat minimal 1.'
    if (qty > 1000) return 'Jumlah maksimal 1.000 per penukaran.'
    if (currentReward.stock !== null && currentReward.stock === 0) return 'Stok hadiah ini habis.'
    if (outOfStock && currentReward.stock !== null) return `Stok tersisa ${formatNumber(currentReward.stock)}.`
    if (notEnough) return `Poinmu belum cukup untuk hadiah ini. Kurang ${formatNumber(missingPointsFor(total, data.balance))} poin lagi.`
    if (currentReward.requires === 'bank') {
      if (!bankName.trim() || !bankNumber.trim() || !bankOwner.trim()) return 'Isi bank, nomor rekening, dan nama pemiliknya.'
      if (!cleanBankNumber(bankNumber)) return 'Nomor rekening harus 5 sampai 30 angka (boleh dipisah spasi, titik, atau tanda hubung).'
    }
    if (currentReward.requires === 'address' && !addressId) {
      return 'Pilih alamat pengiriman.'
    }
    return null
  }

  async function syncDialog(message: string) {
    rotateKey()
    setConfirmStep(false)
    const fresh = await onRefresh()
    if (!fresh) { setError(message); return }
    setSeen(fresh.usable)
    setAddresses(fresh.addresses)
    const updated = fresh.rewards.find((x) => x.id === currentReward.id)
    if (!updated) {
      setBlockedReason('Hadiah ini sudah tidak tersedia.')
      setError('')
      return
    }
    setCurrentReward(updated)
    if (!addressId && updated.requires === 'address' && fresh.addresses[0]) {
      setAddressId(fresh.addresses[0].id)
    }
    const hardBlock = !updated.availability.canRedeem && (
      updated.availability.reason === 'window_closed' ||
      updated.availability.reason === 'year_limit' ||
      updated.availability.reason === 'window_limit' ||
      updated.stock === 0
    )
    if (hardBlock) {
      setBlockedReason(updated.availability.message ?? message)
      setError('')
      return
    }
    const baseMsg = message.replace(/\s*Muat ulang halaman\.?\s*/i, ' ').trim()
    const neededForQty = updated.points * (previewQty || 1)
    const missingForQty = missingPointsFor(neededForQty, fresh.balance)
    const cannotFulfill = fresh.usable < neededForQty
    setError(cannotFulfill
      ? `${baseMsg} Poinmu sekarang ${formatNumber(fresh.usable)} poin (kurang ${formatNumber(missingForQty)} poin lagi).`
      : `${baseMsg} Data hadiah dan poin terbarumu (${formatNumber(fresh.usable)} poin) sudah dimuat. Periksa lagi lalu konfirmasi.`)
  }

  async function submit() {
    if (busy || blockedReason) return
    const problem = validateInputs()
    if (problem) { setError(problem); setConfirmStep(false); return }
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/shopkit/points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rewardId: currentReward.id,
          qty,
          seen,
          seenPoints: currentReward.points,
          seenRequires: currentReward.requires,
          idempotencyKey: idemKey.current,
          ...(currentReward.requires === 'bank' ? { bankName: bankName.trim(), bankNumber: bankNumber.trim(), bankOwner: bankOwner.trim() } : {}),
          ...(currentReward.requires === 'address' ? { addressId } : {}),
        }),
      })
      const body = await res.json().catch(() => ({})) as { ok?: true; code?: string; error?: string; errors?: Record<string, string> }
      if (res.ok && body.ok && body.code) {
        await onDone(body.code)
        return
      }
      if (res.status === 401) { location.href = `/akun/masuk?next=${encodeURIComponent('/akun/poin')}`; return }
      const fieldMsg = body.errors ? Object.values(body.errors)[0] : undefined
      const errMsg = fieldMsg ?? body.error ?? 'Gagal mengirim penukaran.'
      if (res.status === 409 || res.status === 422 || res.status === 404) {
        await syncDialog(errMsg)
        return
      }
      setError(errMsg)
      setConfirmStep(false)
    } catch {
      setError('Gagal terhubung. Periksa koneksi lalu coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
      <DialogHeader className="border-b px-6 py-4 pr-12">
        <DialogTitle className="break-words">{confirmStep ? 'Konfirmasi penukaran' : currentReward.name}</DialogTitle>
        <DialogDescription>
          {blockedReason
            ? 'Penukaran tidak dapat dilanjutkan saat ini.'
            : confirmStep
              ? 'Poin langsung dipotong saat kamu menekan Konfirmasi.'
              : `${formatNumber(currentReward.points)} poin per hadiah · sisa poinmu ${formatNumber(seen)}.`}
        </DialogDescription>
      </DialogHeader>

      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => {
        e.preventDefault()
        if (blockedReason) return
        if (confirmStep) void submit()
        else {
          const problem = validateInputs()
          if (problem) { setError(problem); return }
          setError(''); setConfirmStep(true)
        }
      }}>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4 text-sm">
          {blockedReason ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-destructive">{blockedReason}</p> : <>
            {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-destructive">{error}</p>}

            {!confirmStep ? <>
              <div className="space-y-1.5">
                <Label htmlFor="redeem-qty">Jumlah</Label>
                <Input id="redeem-qty" type="number" inputMode="numeric" value={qtyText}
                  onChange={(e) => { setQtyText(e.target.value); rotateKey(); setError('') }} />
                {currentReward.stock !== null && <p className="text-xs text-muted-foreground">Stok tersisa: {formatNumber(currentReward.stock)}</p>}
              </div>

              <div className="space-y-1 rounded-lg border bg-muted/40 p-3 tabular-nums">
                <div className="flex justify-between"><span>Total poin</span><span className="font-semibold">{formatNumber(total)} poin</span></div>
                <div className="flex justify-between text-muted-foreground"><span>Sisa setelah ditukar</span><span className={left < 0 ? 'font-medium text-destructive' : ''}>{formatNumber(left)} poin</span></div>
              </div>

              {currentReward.requires === 'bank' && <div className="space-y-3">
                <p className="text-xs text-muted-foreground">Toko tidak meminta foto KTP atau KK.</p>
                <div className="space-y-1.5"><Label htmlFor="bank-name">Nama bank</Label>
                  <Input id="bank-name" value={bankName} maxLength={80} placeholder="mis. BCA" onChange={(e) => { setBankName(e.target.value); rotateKey() }} /></div>
                <div className="space-y-1.5"><Label htmlFor="bank-number">Nomor rekening</Label>
                  <Input id="bank-number" inputMode="numeric" value={bankNumber} maxLength={40} onChange={(e) => { setBankNumber(e.target.value); rotateKey() }} /></div>
                <div className="space-y-1.5"><Label htmlFor="bank-owner">Nama pemilik rekening</Label>
                  <Input id="bank-owner" value={bankOwner} maxLength={120} onChange={(e) => { setBankOwner(e.target.value); rotateKey() }} /></div>
              </div>}

              {currentReward.requires === 'address' && <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Toko tidak meminta foto KTP atau KK.</p>
                <Label>Pilih alamat pengiriman</Label>
                {addresses.length === 0
                  ? <p className="rounded-md border p-3 text-muted-foreground">
                    Kamu belum punya alamat tersimpan. <a href="/akun" className="font-medium text-primary underline">Tambahkan alamat di Akun Saya</a> terlebih dulu.
                  </p>
                  : <fieldset className="space-y-2">
                    <legend className="sr-only">Alamat pengiriman</legend>
                    {addresses.map((a) => <label key={a.id} className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 hover:bg-muted/40">
                      <input type="radio" name="redeem-addr" className="mt-0.5 size-4 accent-primary" checked={addressId === a.id} onChange={() => { setAddressId(a.id); rotateKey() }} />
                      <span className="min-w-0">
                        <span className="block font-medium">{a.name}{a.phone ? ` · ${a.phone}` : ''}</span>
                        <span className="block break-words text-xs text-muted-foreground">{a.address}{a.region ? `, ${a.region}` : ''}{a.postalCode ? ` ${a.postalCode}` : ''}</span>
                      </span>
                    </label>)}
                  </fieldset>}
              </div>}

              {currentReward.requires === 'none' && <p className="text-xs text-muted-foreground">Toko tidak meminta foto KTP atau KK.</p>}
            </> : <div className="space-y-3">
              <dl className="space-y-2 rounded-lg border bg-muted/40 p-3">
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Hadiah</dt><dd className="text-right font-medium break-words">{currentReward.name} × {formatNumber(qty)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Poin dipotong</dt><dd className="font-semibold tabular-nums">{formatNumber(total)} poin</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sisa poinmu</dt><dd className="tabular-nums">{formatNumber(left)} poin</dd></div>
                {currentReward.requires === 'bank' && <div className="border-t pt-2"><dt className="text-xs text-muted-foreground">Rekening tujuan</dt><dd className="font-medium">{bankName} · {bankNumber}<span className="block text-xs font-normal text-muted-foreground">a.n. {bankOwner}</span></dd></div>}
                {currentReward.requires === 'address' && <div className="border-t pt-2"><dt className="text-xs text-muted-foreground">Alamat kirim</dt><dd className="text-xs">{addresses.find((a) => a.id === addressId)?.address}</dd></div>}
              </dl>
              <p className="text-xs text-muted-foreground">Pantau status penukaranmu di halaman ini. Kamu dapat membatalkannya selama statusnya masih Menunggu.</p>
            </div>}
          </>}
        </div>

        <DialogFooter className="border-t px-6 py-4">
          {blockedReason
            ? <Button type="button" onClick={onClose}>Tutup</Button>
            : confirmStep
              ? <>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmStep(false)}>Kembali</Button>
                <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Mengirim…</> : 'Konfirmasi Penukaran'}</Button>
              </>
              : <>
                <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
                <Button type="submit" disabled={busy || (currentReward.requires === 'address' && addresses.length === 0)}>Lanjutkan</Button>
              </>}
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
