/** @jsxImportSource react */
// Pelanggan > detail: Saldo card with validUntil, paginated history, and Ubah Saldo dialog (strict amount input, seen check, new date preview).
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  BALANCE_ADJUST_MAX,
  BALANCE_KIND_LABELS,
  BALANCE_REASON_MAX,
  BALANCE_REASON_MIN,
  formatBalanceDate,
  nextBalanceValidUntil,
  type CustomerBalanceView,
} from '@/features/shopkit/balance-contract'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, RequestError } from '@/ui/shared'
import { allowed, refreshAccess } from '../access-client'
import { Field, Select } from './fields'
import { NumberInput, parseWholeInput } from './NumberInput'
import { AdminLink } from './RequireAccess'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function CustomerBalanceCard({ code, name }: { code: string; name: string }) {
  const [page, setPage] = useState(1)
  const [dialogOpen, setDialogOpen] = useState(false)
  const { data, isLoading, error } = useQuery<CustomerBalanceView>({
    queryKey: [`/api/admin/shopkit/customers/${code}/balance`, page],
    queryFn: () => request<CustomerBalanceView>(`/api/admin/shopkit/customers/${code}/balance?page=${page}`),
    retry: false,
  })
  // Hidden cleanly when Saldo Pelanggan is off and this customer has no balance/history.
  if (error instanceof RequestError && error.status === 404) return null
  if (error) return <section className="rounded-xl border bg-card p-4 text-sm text-destructive">{error.message}</section>
  if (isLoading || !data) return <section className="rounded-xl border bg-card p-4 text-sm text-muted-foreground"><Loader2 className="inline size-4 animate-spin" /> Memuat saldo…</section>

  const totalPages = Math.max(1, Math.ceil(data.history.total / data.history.pageSize))
  const canAdjust = allowed('balance.edit') && data.enabled && data.canHoldBalance

  return <section className="min-w-0 rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <div className="min-w-0">
        <h2 className="font-medium">Saldo</h2>
        {!data.enabled && <p className="text-xs text-muted-foreground">Saldo Pelanggan sedang dimatikan. Masa berlaku dijeda.</p>}
      </div>
      {canAdjust && <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>Ubah Saldo</Button>}
    </div>
    <div className="space-y-4 p-4 text-sm">
      <div>
        <p className="text-xs text-muted-foreground">Saldo saat ini</p>
        <p className="text-2xl font-semibold tabular-nums">{rupiah(data.amount)}</p>
        {data.amount > 0 && data.validUntil && <p className="mt-1 text-xs text-muted-foreground">Berlaku sampai {formatBalanceDate(data.validUntil)}.</p>}
        {!data.canHoldBalance && <p className="mt-1 text-xs text-muted-foreground">Saldo hanya untuk pelanggan yang bisa login.</p>}
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">Riwayat saldo ({formatNumber(data.history.total)})</h3>
        {data.history.items.length === 0
          ? <p className="text-muted-foreground">Belum ada catatan saldo.</p>
          : <>
            <ul className="divide-y rounded-lg border">
              {data.history.items.map((h) => <li key={h.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {BALANCE_KIND_LABELS[h.kind] ?? h.kind}
                    {h.orderNumber && <> · <AdminLink className="text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(h.orderNumber)}`}>#{h.orderNumber}</AdminLink></>}
                    {h.actor && <span className="font-normal text-muted-foreground"> · {h.actor}</span>}
                  </p>
                  {h.reason && <p className="wrap-anywhere text-xs text-muted-foreground">{h.reason}</p>}
                  <p className="text-xs text-muted-foreground">{time.format(new Date(h.at))}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className={h.delta > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-destructive'}>
                    {h.delta > 0 ? `+${rupiah(h.delta)}` : `−${rupiah(Math.abs(h.delta))}`}
                  </p>
                  <p className="text-xs text-muted-foreground">Saldo {rupiah(h.after)}</p>
                </div>
              </li>)}
            </ul>
            {totalPages > 1 && <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Halaman {formatNumber(page)} dari {formatNumber(totalPages)}</span>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Halaman sebelumnya"><ChevronLeft className="size-4" /></Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Halaman berikutnya"><ChevronRight className="size-4" /></Button>
              </div>
            </div>}
          </>}
      </div>
    </div>
    {dialogOpen && <AdjustBalanceDialog code={code} name={name} initial={data} onClose={() => setDialogOpen(false)} />}
  </section>
}

function AdjustBalanceDialog({ code, name, initial, onClose }: { code: string; name: string; initial: CustomerBalanceView; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [direction, setDirection] = useState<'add' | 'subtract'>('add')
  const [amount, setAmount] = useState<number | null>(null)
  const [amountError, setAmountError] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [seen, setSeen] = useState(initial.amount)
  const [validUntil, setValidUntil] = useState(initial.validUntil)
  const [today, setToday] = useState(initial.today)
  const [months, setMonths] = useState(initial.months)
  const [staleNote, setStaleNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const newValidUntil = nextBalanceValidUntil(seen, validUntil, today, months, true)

  async function submit(form: HTMLFormElement) {
    if (busy) return
    const nextErrors: Record<string, string> = {}
    const rawInput = (form.elements.namedItem('amount') as HTMLInputElement | null)?.value ?? ''
    const parsed = parseWholeInput(rawInput, { negative: false })
    if (parsed.error) nextErrors.amount = parsed.error
    else if (parsed.value === null || parsed.value < 1 || parsed.value > BALANCE_ADJUST_MAX) nextErrors.amount = 'Isi jumlah antara Rp1 sampai Rp10.000.000.'
    const trimmed = reason.trim()
    if (trimmed.length < BALANCE_REASON_MIN || trimmed.length > BALANCE_REASON_MAX) {
      nextErrors.reason = `Isi alasan (${BALANCE_REASON_MIN}–${BALANCE_REASON_MAX} karakter).`
    }
    if (Object.keys(nextErrors).length) { setErrors(nextErrors); return }
    setBusy(true); setErrors({}); setStaleNote('')
    try {
      await request(`/api/admin/shopkit/customers/${code}/balance`, 'POST', {
        direction,
        amount: parsed.value!,
        reason: trimmed,
        seen,
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`/api/admin/shopkit/customers/${code}/balance`] }),
        refreshAccess(),
      ])
      toast.success('Saldo pelanggan diperbarui.')
      onClose()
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) {
        const latest = await request<CustomerBalanceView>(`/api/admin/shopkit/customers/${code}/balance?page=1`).catch(() => null)
        if (latest) {
          setSeen(latest.amount)
          setValidUntil(latest.validUntil)
          setToday(latest.today)
          setMonths(latest.months)
          setStaleNote(`Saldo terbaru sekarang ${rupiah(latest.amount)}. Periksa lagi sebelum menyimpan.`)
        }
        setErrors({ form: failure.message })
      } else if (failure instanceof RequestError && failure.status === 422) {
        const fields = (failure.data as { errors?: Record<string, string> } | null)?.errors
        setErrors(fields ?? { form: failure.message })
      } else {
        setErrors({ form: failure instanceof Error ? failure.message : 'Gagal mengubah saldo.' })
      }
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Ubah Saldo {name}</DialogTitle>
        <DialogDescription>
          Untuk koreksi atau hadiah dari toko, bukan untuk mencatat uang titipan atau pembayaran di muka dari pelanggan.
        </DialogDescription>
      </DialogHeader>
      <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget) }}>
        <p className="text-sm text-muted-foreground">Saldo sekarang: <strong className="text-foreground tabular-nums">{rupiah(seen)}</strong></p>
        {staleNote && <Alert><AlertDescription>{staleNote}</AlertDescription></Alert>}
        {errors.form && <Alert variant="destructive" role="alert"><AlertDescription>{errors.form}</AlertDescription></Alert>}
        <Field id="bal-direction" label="Perubahan">
          <Select id="bal-direction" value={direction} options={[{ value: 'add', label: 'Tambah saldo' }, { value: 'subtract', label: 'Kurangi saldo' }]} onChange={(v) => setDirection(v as 'add' | 'subtract')} />
        </Field>
        <Field id="bal-amount" label="Jumlah (Rp)" error={amountError ?? errors.amount}>
          <NumberInput id="bal-amount" name="amount" strict value={amount} onChange={(v) => { setAmount(v); if (errors.amount) setErrors(({ amount: _, ...rest }) => rest) }} onError={setAmountError} aria-invalid={!!(amountError || errors.amount) || undefined} />
        </Field>
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          {direction === 'add'
            ? <>Masa berlaku setelah ditambah: <strong className="text-foreground">{formatBalanceDate(newValidUntil)}</strong>.</>
            : seen > 0 && validUntil
              ? <>Mengurangi saldo tidak mengubah masa berlaku ({formatBalanceDate(validUntil)}).</>
              : <>Mengurangi saldo tidak mengubah masa berlaku.</>}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="bal-reason">Alasan</Label>
          <Textarea id="bal-reason" className="field-sizing-fixed" rows={3} maxLength={BALANCE_REASON_MAX} value={reason} aria-invalid={!!errors.reason || undefined}
            onChange={(e) => { setReason(e.target.value); setErrors((prev) => ({ ...prev, reason: '' })) }}
            placeholder="Contoh: Koreksi selisih atau hadiah loyalitas" />
          {errors.reason ? <p className="text-xs text-destructive">{errors.reason}</p> : <p className="text-xs text-muted-foreground">{BALANCE_REASON_MIN}–{BALANCE_REASON_MAX} karakter. Alasan ini terlihat oleh pelanggan.</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Simpan Saldo</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
