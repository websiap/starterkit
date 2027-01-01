/** @jsxImportSource react */
// Pelanggan > detail (`/admin/customer/:code/detail`): Ringkasan (contact, type, Total Belanja, tags, notes,
// addresses), orders, and (when points are on and allowed) Poin card with Ubah Poin.
import { allowed, affiliateOpen, balanceOn, hasBalance, pointsOn, useAffiliateState, useBalanceState, usePointsState } from '../access-client'
import { AdminLink } from './RequireAccess'
import { CustomerAffiliateCard } from './CustomerAffiliateCard'
import { CustomerBalanceCard } from './CustomerBalanceCard'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, KeyRound, Loader2, LogIn, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CUSTOMER_EVENT_LABELS, CUSTOMER_TYPE_LABELS, PASSWORD_MIN, type Customer } from '@/features/shopkit/customer'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { dateLabel } from '@/features/shopkit/format'
import type { PaymentStatus, ShippingStatus } from '@/features/shopkit/order'
import type { CustomerPointsView } from '@/features/shopkit/points'
import type { CustomerDeleteInfo } from '@/features/shopkit/points-contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, RequestError } from '@/ui/shared'
import { ExportMenu } from './ExportMenu'
import { Field, Select } from './fields'
import { NumberInput, parseWholeInput } from './NumberInput'
import { PaymentBadge, ShippingBadge } from './OrderStatus'
import { deleteCustomerDescription, periodLabel, pointEntryKindLabel } from './points-ui'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const back = { to: '/admin/customer', label: 'Pelanggan' }

export default function CustomerDetail() {
  usePointsState()
  useBalanceState()
  useAffiliateState()
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [deleting, setDeleting] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [password, setPassword] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState('')
  const { data: c, error } = useQuery<Customer>({ queryKey: [`/api/admin/shopkit/customers/${code}`] })
  const showPoints = allowed('point.view') && pointsOn()
  const showBalance = allowed('balance.view') && (balanceOn() || hasBalance())
  const showAffiliate = allowed('affiliate.view') && affiliateOpen()
  const { data: deleteInfo, isLoading: deleteInfoLoading } = useQuery<CustomerDeleteInfo>({
    queryKey: [`/api/admin/shopkit/customers/${code}/delete-info`],
    enabled: deleting && allowed('customer.delete'),
    gcTime: 0,
  })
  if (error) return <div className="space-y-6"><PageHeader title="Pelanggan" back={back} /><EmptyState title="Pelanggan tidak ditemukan" description={error.message} /></div>
  if (!c) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const name = `${c.firstName} ${c.lastName}`.trim()

  async function confirmDelete() {
    if (deleteBusy || deleteInfoLoading || deleteInfo?.canDelete === false) return
    setDeleteBusy(true)
    try {
      await request(`/api/admin/shopkit/customers/${c!.code}`, 'DELETE')
      toast.success('Pelanggan dihapus.')
      setDeleting(false)
      await navigate(back.to)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus pelanggan.')
    } finally {
      setDeleteBusy(false)
    }
  }

  return <div className="space-y-6">
    <PageHeader title={name} back={back} description={`${c.code} · terdaftar ${time.format(new Date(c.createdAt))}`}
      actions={<div className="flex flex-wrap gap-2">
        {allowed('customer.login') && <><Button variant="outline" onClick={() => void loginAs(c.code)}><LogIn />Login Sebagai Pelanggan</Button>
        <Button variant="outline" onClick={() => { setPassword(''); setPasswordError('') }}><KeyRound />Ubah Password</Button></>}
        {allowed('customer.edit') && <Button variant="outline" asChild><Link to={`/admin/customer/${c.code}/edit`}><Pencil />Edit</Link></Button>}
        {allowed('customer.delete') && <Button variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 />Hapus</Button>}</div>} />
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0 space-y-6">
        {showPoints && <CustomerPointsCard code={c.code} name={name} customerType={c.type} />}
        {showBalance && <CustomerBalanceCard code={c.code} name={name} />}
        {showAffiliate && <CustomerAffiliateCard code={c.code} customerType={c.type} />}
        <section className="rounded-xl border bg-card">
          <h2 className="border-b px-4 py-3 font-medium">Order ({c.orderCount})</h2>
          {c.orders.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Belum ada order.</p> : <ul className="divide-y">
            {c.orders.map((o) => <li key={o.number} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div><AdminLink className="font-medium hover:text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(o.number)}`}>#{o.number}</AdminLink>
                <p className="text-xs text-muted-foreground">{time.format(new Date(o.created_at))}</p></div>
              <div className="flex flex-wrap items-center gap-2"><PaymentBadge status={o.payment_status as PaymentStatus} /><ShippingBadge status={o.shipping_status as ShippingStatus} />
                <span className="w-28 text-right tabular-nums">{o.total === null ? 'Menunggu ongkir' : rupiah(o.total)}</span></div>
            </li>)}
          </ul>}
        </section>
        {c.events.length > 0 && <section className="min-w-0 rounded-xl border bg-card">
          <h2 className="border-b px-4 py-3 font-medium">Riwayat</h2>
          <ol className="space-y-3 p-4 text-sm">{c.events.map((e, i) => <li key={i} className="min-w-0">
            <p className="wrap-anywhere font-medium">{CUSTOMER_EVENT_LABELS[e.type] ?? e.type}{e.actor && <span className="font-normal text-muted-foreground"> · {e.actor}</span>}</p>
            {e.detail && <p className="wrap-anywhere">{e.detail}</p>}<p className="text-xs text-muted-foreground">{time.format(new Date(e.at))}</p>
          </li>)}</ol>
        </section>}
      </div>
      <aside className="space-y-4 rounded-xl border bg-card p-4 text-sm lg:sticky lg:top-20 lg:self-start">
        <Fact label="Tipe"><Badge variant={c.type === 'login' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge></Fact>
        <Fact label="Grup Reseller">{c.resellerGroup ? <Badge variant="outline">{c.resellerGroup.name}</Badge> : <span className="text-muted-foreground">Bukan reseller</span>}</Fact>
        <Fact label="Total Belanja"><span className="text-base font-semibold tabular-nums">{rupiah(c.totalSpent)}</span><p className="text-xs text-muted-foreground">Dari order yang sudah terbayar.</p></Fact>
        <Fact label="Kontak"><p>{c.email || '–'}</p><p>{c.phone || '–'}</p><p className="text-muted-foreground">{c.newsletter ? 'Berlangganan newsletter' : 'Tidak berlangganan newsletter'}</p></Fact>
        {c.tags.length > 0 && <Fact label="Tags"><div className="flex flex-wrap gap-1">{c.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}</div></Fact>}
        {c.notes && <Fact label="Catatan"><p className="whitespace-pre-line">{c.notes}</p></Fact>}
        <Fact label="Alamat">{c.addresses.length === 0 ? <p className="text-muted-foreground">Belum ada alamat.</p> : <ul className="space-y-3">
          {c.addresses.map((a) => <li key={a.id}><p className="font-medium">{a.name}{a.phone && <span className="font-normal text-muted-foreground"> · {a.phone}</span>}</p>
            <p>{a.address}</p><p className="text-muted-foreground">{a.region}{a.postalCode && ` ${a.postalCode}`}</p></li>)}
        </ul>}</Fact>
      </aside>
    </div>
    <ConfirmDialog open={password !== null} onOpenChange={(open) => { if (!open) setPassword(null) }} title={`Ubah password ${name}`} confirmLabel="Simpan Password"
      description="Pelanggan menjadi Bisa Login dan perlu masuk lagi di semua perangkat. Beri tahu password ini kepadanya."
      onConfirm={async () => {
        try {
          await request(`/api/admin/shopkit/customers/${c.code}/password`, 'PUT', { password })
          toast.success('Password pelanggan disimpan.'); setPassword(null)
        } catch (failure) {
          const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
          setPasswordError(fields?.password ?? (failure instanceof Error ? failure.message : 'Gagal menyimpan.'))
          throw failure
        }
      }}>
      <div className="space-y-1.5"><Label htmlFor="customer-password">Password baru</Label>
        <Input id="customer-password" type="text" autoComplete="off" value={password ?? ''} onChange={(e) => { setPassword(e.target.value); setPasswordError('') }} />
        {passwordError ? <p className="text-sm text-destructive">{passwordError}</p> : <p className="text-xs text-muted-foreground">Minimal {PASSWORD_MIN} karakter.</p>}</div>
    </ConfirmDialog>
    <AlertDialog open={deleting} onOpenChange={(open) => { if (!deleteBusy) setDeleting(open) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{deleteInfo?.canDelete === false ? `${name} belum bisa dihapus` : `Hapus ${name}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleteInfoLoading ? 'Memeriksa data pelanggan…' : deleteCustomerDescription(deleteInfo)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteBusy}>{deleteInfo?.canDelete === false ? 'Tutup' : 'Batal'}</AlertDialogCancel>
          {deleteInfo?.canDelete !== false && <Button variant="destructive" disabled={deleteBusy || deleteInfoLoading} onClick={() => void confirmDelete()}>
            {deleteBusy ? 'Menghapus…' : 'Hapus'}
          </Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}

function CustomerPointsCard({ code, name, customerType }: { code: string; name: string; customerType: Customer['type'] }) {
  const [page, setPage] = useState(1)
  const [adjusting, setAdjusting] = useState(false)
  const { data, error, refetch } = useQuery<CustomerPointsView>({ queryKey: [`/api/admin/shopkit/customers/${code}/points?page=${page}`] })
  const totalPages = data ? Math.max(1, Math.ceil(data.history.total / data.history.pageSize)) : 1
  const periodNames = new Map<number, string>()
  if (data) {
    for (const p of data.periods) {
      if (p.periodId !== null) periodNames.set(p.periodId, p.usableUntil === null ? `Sejak ${dateLabel(p.firstDay)}` : `Periode ${p.firstDay.slice(0, 4)}`)
    }
  }
  const showHistoryPeriod = !!data && (data.periods.length > 1 || new Set(data.history.items.map((h) => h.periodId)).size > 1)

  return <section className="min-w-0 rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 className="font-medium">Poin</h2>
      <div className="flex flex-wrap items-center gap-2">
        <ExportMenu files={[{ kind: 'points', label: 'Riwayat Poin (semua pelanggan)' }]} />
        {allowed('point.edit') && <Button size="sm" variant="outline" onClick={() => setAdjusting(true)}>Ubah Poin</Button>}
      </div>
    </div>
    <div className="space-y-4 p-4 text-sm">
      {error ? <p className="text-destructive">{error.message}</p>
        : !data ? <p className="text-muted-foreground">Memuat poin…</p>
        : <>
          <div className={`grid gap-3 ${data.totals.balance !== data.totals.usable ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Bisa dipakai</p><p className="mt-1 text-lg font-semibold tabular-nums">{formatNumber(data.totals.usable)}</p></div>
            <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Tertunda</p><p className="mt-1 text-lg font-semibold tabular-nums">{formatNumber(data.totals.pending)}</p></div>
            {data.totals.balance !== data.totals.usable && <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Poin berjalan</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{formatNumber(data.totals.balance)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{data.totals.balance < 0 ? 'Termasuk minus dari periode yang belum ditutup.' : 'Berbeda karena ada periode lain yang minus.'}</p>
            </div>}
          </div>

          {data.periods.length > 0 && <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Per periode</h3>
            <ul className="divide-y rounded-lg border">
              {data.periods.map((p) => <li key={p.periodId ?? `run-${p.firstDay}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span>{periodLabel(p)}</span>
                    {p.running && <Badge variant="outline">Berjalan</Badge>}
                    {p.closed && <Badge variant="secondary">Ditutup</Badge>}
                  </p>
                  {!p.closed && <p className="text-xs text-muted-foreground">Tertunda: {formatNumber(p.pending)} · Poin berikutnya: {rupiah(p.nextPointIn)}</p>}
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{formatNumber(p.balance)} poin</span>
              </li>)}
            </ul>
          </div>}

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Riwayat poin ({formatNumber(data.history.total)})</h3>
            {data.history.items.length === 0 ? <p className="text-muted-foreground">Belum ada catatan poin.</p>
              : <>
                <ul className="divide-y rounded-lg border">
                  {data.history.items.map((h) => <li key={h.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {h.balanceEntryId != null && h.convertedAmount != null
                          ? `Diubah jadi saldo ${rupiah(h.convertedAmount)}`
                          : pointEntryKindLabel(h)}
                        {h.orderNumber && <> · <AdminLink className="text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(h.orderNumber)}`}>#{h.orderNumber}</AdminLink></>}
                        {h.actor && <span className="font-normal text-muted-foreground"> · {h.actor}</span>}
                      </p>
                      {h.reason && !(h.balanceEntryId != null && h.reason === 'Diubah jadi saldo') && <p className="wrap-anywhere text-xs text-muted-foreground">{h.reason}</p>}
                      <p className="text-xs text-muted-foreground">{time.format(new Date(h.at))}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className={h.delta > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-destructive'}>
                        {h.delta > 0 ? `+${formatNumber(h.delta)}` : formatNumber(h.delta)}
                      </p>
                      <p className="text-xs text-muted-foreground">{showHistoryPeriod && periodNames.get(h.periodId) ? `${periodNames.get(h.periodId)} · ` : ''}Sisa {formatNumber(h.after)} poin</p>
                    </div>
                  </li>)}
                </ul>
                {totalPages > 1 && <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-muted-foreground tabular-nums">Halaman {page} / {totalPages}</span>
                  <div className="flex gap-1">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft />Sebelumnya</Button>
                    <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Berikutnya<ChevronRight /></Button>
                  </div>
                </div>}
              </>}
          </div>
        </>}
    </div>
    {adjusting && data && <AdjustPointsDialog code={code} name={name} canAutoConvert={data.autoConvert?.active === true && customerType === 'login'} pointValue={data.autoConvert?.pointValue ?? 0} totalSignedBalance={data.totals.balance} periods={data.periods.filter((p) => !p.closed)} onClose={() => setAdjusting(false)} onSaved={() => { setAdjusting(false); void refetch() }} />}
  </section>
}

function AdjustPointsDialog({ code, name, canAutoConvert, pointValue, totalSignedBalance, periods: initialPeriods, onClose, onSaved }: {
  code: string
  name: string
  canAutoConvert: boolean
  pointValue: number
  totalSignedBalance: number
  periods: CustomerPointsView['periods']
  onClose: () => void
  onSaved: () => void
}) {
  const qc = useQueryClient()
  const keyOf = (p: CustomerPointsView['periods'][number]) => (p.periodId === null ? 'running' : String(p.periodId))
  const [periods, setPeriods] = useState(initialPeriods)
  const defaultPeriod = initialPeriods.find((p) => p.running) ?? initialPeriods[0]
  const [periodKey, setPeriodKey] = useState<string>(defaultPeriod ? keyOf(defaultPeriod) : 'running')
  const [seen, setSeen] = useState<number>(defaultPeriod ? defaultPeriod.balance : 0)
  const [direction, setDirection] = useState<'add' | 'sub'>('add')
  const [amount, setAmount] = useState<number | null>(null)
  const [amountError, setAmountError] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [conflict, setConflict] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)

  const chosenPeriod = periods.find((p) => keyOf(p) === periodKey) ?? null
  const autoPreview = (() => {
    if (!canAutoConvert || direction !== 'add' || !amount || amount <= 0 || pointValue < 1) return null
    const usableAfterAdd = Math.max(0, totalSignedBalance + amount)
    const periodAfterAdd = seen + amount
    const qty = Math.max(0, Math.min(amount, usableAfterAdd, periodAfterAdd))
    if (qty <= 0) return `${formatNumber(amount)} poin ini menutup minus, jadi belum menjadi saldo.`
    const rp = qty * pointValue
    return qty === amount
      ? `${formatNumber(amount)} poin ini langsung menjadi saldo ${rupiah(rp)}.`
      : `${formatNumber(amount - qty)} poin menutup minus; ${formatNumber(qty)} poin langsung menjadi saldo ${rupiah(rp)}.`
  })()

  async function refreshBalance(messagePrefix?: string) {
    if (refreshing) return
    setRefreshing(true)
    try {
      const fresh = await request<CustomerPointsView>(`/api/admin/shopkit/customers/${code}/points?page=1`)
      const open = fresh.periods.filter((p) => !p.closed)
      setPeriods(open)
      const matched = open.find((p) => keyOf(p) === periodKey) ?? open.find((p) => p.running) ?? open[0] ?? null
      const nextSeen = matched ? matched.balance : 0
      setSeen(nextSeen)
      if (matched && keyOf(matched) !== periodKey) setPeriodKey(keyOf(matched))
      setConflict(messagePrefix ? `${messagePrefix} Jumlah poin terbaru sekarang ${formatNumber(nextSeen)} poin. Periksa lagi lalu simpan.` : '')
      if (!messagePrefix) toast.success(`Poin terbaru dimuat: ${formatNumber(nextSeen)} poin.`)
    } catch {
      if (messagePrefix) setConflict(`${messagePrefix} Tekan "Muat poin terbaru" untuk memperbarui jumlah poin.`)
      else toast.error('Gagal memuat poin terbaru.')
    } finally {
      setRefreshing(false)
    }
  }

  async function submit(formEl: HTMLFormElement) {
    if (busy) return
    const rawAmount = String(new FormData(formEl).get('amount') ?? '')
    const parsedAmount = parseWholeInput(rawAmount, { negative: false })
    if (parsedAmount.error) {
      setAmountError(parsedAmount.error)
      return
    }
    if (amountError) return
    setBusy(true); setErrors({}); setConflict('')
    const abs = parsedAmount.value ?? amount ?? 0
    const delta = direction === 'add' ? abs : -abs
    try {
      const res = await request<{ ok: true; convertedPoints?: number; convertedAmount?: number }>(`/api/admin/shopkit/customers/${code}/points`, 'POST', {
        periodId: chosenPeriod ? chosenPeriod.periodId : null,
        delta,
        seen,
        reason,
      })
      toast.success(res.convertedPoints && res.convertedPoints > 0
        ? `${formatNumber(res.convertedPoints)} poin langsung menjadi saldo ${rupiah(res.convertedAmount ?? 0)}.`
        : 'Poin pelanggan diperbarui.')
      await qc.invalidateQueries()
      onSaved()
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) {
        const cleanMsg = (failure.message || 'Jumlah poin baru saja berubah.').replace(/\s*Muat ulang halaman\.?\s*/i, ' ').trim()
        await refreshBalance(cleanMsg)
      } else {
        const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
        if (fields) setErrors(fields)
        toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal mengubah poin.')
      }
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="min-w-0 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Ubah Poin {name}</DialogTitle>
        <DialogDescription>Tambahkan atau kurangi poin dengan alasan yang dicatat di riwayat pelanggan.</DialogDescription>
      </DialogHeader>
      <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget) }}>
        {conflict && <Alert variant="destructive" role="alert">
          <AlertDescription className="space-y-2">
            <p>{conflict}</p>
            <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={() => void refreshBalance()}>
              {refreshing ? 'Memuat…' : 'Muat poin terbaru'}
            </Button>
          </AlertDescription>
        </Alert>}
        {periods.length > 0 && <div className="space-y-1.5">
          <Field id="adj-period" label="Periode poin">
            <Select id="adj-period" value={periodKey} onChange={(nextKey) => {
              setPeriodKey(nextKey)
              const p = periods.find((item) => keyOf(item) === nextKey)
              setSeen(p ? p.balance : 0)
              setConflict('')
            }}
              options={periods.map((p) => ({
                value: keyOf(p),
                label: `${periodLabel(p)}${p.running ? ' (berjalan)' : ''} · ${formatNumber(p.balance)} poin`,
              }))} />
          </Field>
          {chosenPeriod && !chosenPeriod.running && chosenPeriod.usableUntil && <p className="text-xs text-amber-700 dark:text-amber-400">
            Poin di periode ini hanya berlaku sampai {dateLabel(chosenPeriod.usableUntil)}.
          </p>}
        </div>}
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Tindakan</legend>
          <div className="flex gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="adj-dir" className="accent-primary" checked={direction === 'add'} onChange={() => setDirection('add')} />Tambah poin
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="adj-dir" className="accent-primary" checked={direction === 'sub'} onChange={() => setDirection('sub')} />Kurangi poin
            </label>
          </div>
        </fieldset>
        <Field id="adj-amount" label="Jumlah poin" error={amountError ?? errors.delta} hint={`Poin periode ini sekarang: ${formatNumber(seen)} poin. Bilangan bulat 1 sampai 1.000.000.`}>
          <NumberInput id="adj-amount" name="amount" strict value={amount} onChange={(v) => { setAmount(v); if (errors.delta) setErrors(({ delta: _, ...rest }) => rest) }} onError={setAmountError} aria-invalid={!!(amountError || errors.delta) || undefined} />
        </Field>
        {autoPreview && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{autoPreview}</p>}
        <Field id="adj-reason" label="Alasan" error={errors.reason} hint="5 sampai 200 karakter. Alasan ini akan tampil di riwayat poin pelanggan.">
          <Textarea id="adj-reason" className="field-sizing-fixed" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason || undefined} />
        </Field>
        {errors.seen && <p className="text-xs text-destructive">{errors.seen}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Poin'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** Opens the storefront in a new tab, signed in as the customer (this browser's customer session is replaced). */
async function loginAs(code: string) {
  const tab = window.open('', '_blank')
  try {
    const { url } = await request<{ url: string }>(`/api/admin/shopkit/customers/${code}/login-as`, 'POST')
    if (tab) tab.location.href = url; else window.location.href = url
  } catch (failure) { tab?.close(); toast.error(failure instanceof Error ? failure.message : 'Gagal masuk sebagai pelanggan.') }
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-1 text-xs text-muted-foreground">{label}</p>{children}</div>
}
