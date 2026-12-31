/** @jsxImportSource react */
// Apps > Poin Loyalitas (`/admin/app/points`): Aturan, Hadiah, and Jadwal. Always listed under Apps (point.manage).
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRevalidator } from 'react-router-dom'
import { ArrowDown, ArrowUp, Eye, EyeOff, ImageOff, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { refreshAccess } from '../access-client'
import type { ResellerGroup } from '../customer'
import { dateLabel, formatNumber, rupiah } from '../format'
import type { PointSettingsView, PointsFor, PointsWhen } from '../points'
import type { CountPreview, PointsUse } from '../points-contract'
import type { RewardRequires, RewardScheduleMode, RewardView, RewardWindowView } from '../rewards'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import { Field, Select, Side } from './fields'
import { ImagesField } from './ImagesField'
import { NumberInput } from './NumberInput'
import { countEstimateText, defaultWindowDates, monthDayLabel, nextPeriodHint, periodLabel, pointsExampleHint, pointValueExampleText, rateHint, REQUIRES_LABELS } from './points-ui'
import { APP_LINKS, SectionNav } from './SectionNav'
import { AdminLink } from './RequireAccess'

const POINTS_API = '/api/admin/shopkit/points'
const REWARDS_API = '/api/admin/shopkit/rewards'
const SCHEDULE_API = '/api/admin/shopkit/rewards/schedule'
const descriptionFor = (use?: PointsUse) =>
  use === 'balance' ? 'Beri poin untuk belanja pelanggan yang bisa diubah menjadi saldo.'
    : use === 'both' ? 'Beri poin untuk belanja pelanggan yang bisa ditukar hadiah atau diubah menjadi saldo.'
    : 'Beri poin untuk belanja pelanggan yang bisa ditukar hadiah.'

type Tab = 'rules' | 'rewards' | 'schedule'

export default function PointsSettings() {
  const [tab, setTab] = useState<Tab>('rules')
  const { data, error, refetch } = useQuery<PointSettingsView>({
    queryKey: [POINTS_API],
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => (query.state.data?.countJob ? 30_000 : false),
  })

  const description = descriptionFor(data?.use)

  if (!data) {
    return <div className="space-y-6">
      <PageHeader title="Poin Loyalitas" description={description} />
      <SectionNav links={APP_LINKS} label="Apps" />
      {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
        : <p role="status" className="text-sm text-muted-foreground">Memuat pengaturan…</p>}
    </div>
  }

  if (!data.enabled) {
    return <div className="space-y-6">
      <PageHeader title="Poin Loyalitas" description={description} />
      <SectionNav links={APP_LINKS} label="Apps" />
      <OffView initial={data} onSaved={() => void refetch()} />
    </div>
  }

  const showRewardsTabs = data.use !== 'balance'
  const activeTab: Tab = !showRewardsTabs ? 'rules' : tab

  return <div className="space-y-6">
    <PageHeader title="Poin Loyalitas" description={description} />
    <SectionNav links={APP_LINKS} label="Apps" />
    {showRewardsTabs ? <Tabs value={activeTab} onValueChange={(v) => setTab(v as Tab)} className="space-y-6">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="rules">Aturan</TabsTrigger>
        <TabsTrigger value="rewards">Hadiah</TabsTrigger>
        <TabsTrigger value="schedule">Jadwal</TabsTrigger>
      </TabsList>
      <TabsContent value="rules" className="m-0"><RulesForm initial={data} onSaved={() => void refetch()} /></TabsContent>
      <TabsContent value="rewards" className="m-0"><RewardsTab /></TabsContent>
      <TabsContent value="schedule" className="m-0"><ScheduleTab settings={data} /></TabsContent>
    </Tabs> : <RulesForm initial={data} onSaved={() => void refetch()} />}
  </div>
}

/** Compact screen when Poin Loyalitas is switched off: short explanation, stopped-count notice if any, and enable switch. */
function OffView({ initial, onSaved }: { initial: PointSettingsView; onSaved: () => void }) {
  const revalidator = useRevalidator()
  const year = initial.today.slice(0, 4)
  const yearStart = `${year}-01-01`
  const [from, setFrom] = useState(initial.countStopped?.fromDay === yearStart ? yearStart : initial.today)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const showJanPreview = from === yearStart && from !== initial.today
  const { data: preview } = useQuery<CountPreview>({
    queryKey: [`${POINTS_API}/count-preview?from=${encodeURIComponent(from)}`],
    enabled: showJanPreview,
    gcTime: 0,
  })

  async function enable() {
    if (busy) return
    setBusy(true); setError('')
    try {
      await request(POINTS_API, 'PUT', {
        enabled: true,
        from,
        for: initial.for,
        per: initial.per,
        when: initial.when,
        yearly: initial.yearly,
        until: initial.until,
        arrivalDays: initial.arrivalDays,
        waitDays: initial.waitDays,
        use: initial.use,
        pointValue: initial.pointValue,
        autoBalance: initial.autoBalance,
      })
      await refreshAccess()
      revalidator.revalidate()
      toast.success('Poin Loyalitas diaktifkan.')
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Gagal mengaktifkan Poin Loyalitas.')
    } finally {
      setBusy(false)
    }
  }

  return <Card className="max-w-2xl">
    <CardHeader>
      <CardTitle>Poin Loyalitas sedang nonaktif</CardTitle>
      <CardDescription>
        {initial.use === 'balance'
          ? 'Aktifkan untuk memberi poin dari belanja pelanggan yang bisa diubah menjadi saldo di halaman akun.'
          : 'Aktifkan untuk memberi poin dari belanja pelanggan yang bisa ditukar hadiah di halaman akun.'}
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      {initial.countStopped && <Alert>
        <AlertDescription>
          <p>
            Penghitungan belanja sebelumnya (sejak {dateLabel(initial.countStopped.fromDay)}) belum selesai
            {initial.countStopped.total !== null
              ? ` (${formatNumber(initial.countStopped.doneTotal)} dari ${formatNumber(initial.countStopped.total)} order).`
              : ` (${formatNumber(initial.countStopped.doneTotal)} order).`}
            {' '}Pilih <strong>1 Januari {year}</strong> di bawah untuk melanjutkannya tanpa menghitung ganda.
          </p>
        </AlertDescription>
      </Alert>}
      <p className="text-sm text-muted-foreground">
        {initial.use === 'balance'
          ? 'Saat nonaktif, poin disembunyikan dari pelanggan dan tidak bisa diubah menjadi saldo. Data yang sudah ada tetap tersimpan.'
          : 'Saat nonaktif, poin dan hadiah disembunyikan dari pelanggan. Permintaan penukaran yang sudah masuk tetap bisa Anda selesaikan di menu Pelanggan > Penukaran Hadiah.'}
      </p>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Hitung belanja sejak</legend>
        <p className="text-sm text-muted-foreground">Order yang sudah dibayar sejak tanggal itu dihitung dengan aturan yang berlaku sekarang, termasuk order yang dulu tidak mendapat poin. Order yang sudah mendapat poin tetap mendapatkannya.</p>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm hover:bg-muted/50">
          <input type="radio" name="off-from" className="mt-0.5 size-4 accent-primary" checked={from === initial.today} onChange={() => setFrom(initial.today)} />
          <span><span className="block font-medium">Hari ini ({dateLabel(initial.today)})</span><span className="block text-muted-foreground">Order yang dibayar mulai hari ini ikut dihitung.{initial.countStopped ? ' Penghitungan sebelumnya dihentikan dan order lama yang belum dihitung tidak ikut dihitung.' : ''}</span></span>
        </label>
        {yearStart !== initial.today && <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm hover:bg-muted/50">
          <input type="radio" name="off-from" className="mt-0.5 size-4 accent-primary" checked={from === yearStart} onChange={() => setFrom(yearStart)} />
          <span><span className="block font-medium">1 Januari {year}</span><span className="block text-muted-foreground">{initial.countStopped ? 'Melanjutkan penghitungan sebelumnya tanpa menghitung ganda.' : 'Order terbayar sejak awal tahun ikut dihitung bertahap setelah Anda menyimpan.'}</span></span>
        </label>}
        {showJanPreview && preview && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          {countEstimateText(preview)}
          {initial.use === 'balance' && initial.autoBalance && initial.balanceEnabled && ' Karena Langsung jadi saldo aktif, poin yang dihitung akan langsung masuk ke saldo pelanggan.'}
        </p>}
      </fieldset>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button disabled={busy} onClick={() => void enable()}>
        {busy ? <><Loader2 className="animate-spin" />Mengaktifkan…</> : 'Aktifkan Poin Loyalitas'}
      </Button>
    </CardContent>
  </Card>
}

function RulesForm({ initial, onSaved }: { initial: PointSettingsView; onSaved: () => void }) {
  const revalidator = useRevalidator()
  const { data: groups } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const [form, setForm] = useState({
    enabled: initial.enabled,
    from: initial.from || initial.today,
    for: initial.for,
    per: initial.per,
    when: initial.when,
    yearly: initial.yearly,
    until: initial.until || '01-31',
    arrivalDays: initial.arrivalDays,
    waitDays: initial.waitDays,
    use: initial.use,
    pointValue: initial.pointValue,
    autoBalance: initial.autoBalance,
  })
  const [baseline, setBaseline] = useState(form)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirmWarning, setConfirmWarning] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const next = {
      enabled: initial.enabled,
      from: initial.from || initial.today,
      for: initial.for,
      per: initial.per,
      when: initial.when,
      yearly: initial.yearly,
      until: initial.until || '01-31',
      arrivalDays: initial.arrivalDays,
      waitDays: initial.waitDays,
      use: initial.use,
      pointValue: initial.pointValue,
      autoBalance: initial.autoBalance,
    }
    setBaseline(next)
    setForm((cur) => (JSON.stringify(cur) === JSON.stringify(baseline) ? next : cur))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.enabled, initial.from, initial.per, initial.when, initial.yearly, initial.until, initial.arrivalDays, initial.waitDays, initial.use, initial.pointValue, initial.autoBalance, JSON.stringify(initial.for)])

  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  useUnsaved(dirty, busy)

  const year = initial.today.slice(0, 4)
  const yearStart = `${year}-01-01`
  const hasStoredOtherFrom = !!initial.from && initial.from !== initial.today && initial.from !== yearStart
  const showJanPreview = form.from === yearStart && (form.from !== initial.from || !!initial.countStopped)
  const { data: preview } = useQuery<CountPreview>({
    queryKey: [`${POINTS_API}/count-preview?from=${encodeURIComponent(form.from)}`],
    enabled: showJanPreview,
    gcTime: 0,
  })

  const hintNext = nextPeriodHint(initial.period)
  const selectedList = Array.isArray(form.for) ? form.for : []
  const noGroupSelected = Array.isArray(form.for) && form.for.length === 0
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((cur) => ({ ...cur, [key]: value }))
    setErrors(({ [key]: _, ...rest }) => rest)
  }

  function toggleTarget(target: 'none' | number, checked: boolean) {
    const current: ('none' | number)[] = Array.isArray(form.for) ? form.for : []
    const next = checked ? [...new Set([...current, target])] : current.filter((x) => x !== target)
    set('for', next)
  }

  async function save(confirmAutoConvert = false) {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      await request(POINTS_API, 'PUT', confirmAutoConvert ? { ...form, confirmAutoConvert: true } : form)
      setConfirmWarning(null)
      setBaseline(form)
      await refreshAccess()
      revalidator.revalidate()
      toast.success(form.enabled ? 'Aturan poin disimpan.' : 'Poin Loyalitas dinonaktifkan.')
      onSaved()
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) {
        const warn = (failure.data as { autoConvertWarning?: { kind: string }; error?: string } | null)?.autoConvertWarning
        if (warn) {
          setConfirmWarning(failure.message)
          return
        }
      }
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan aturan poin.')
    } finally {
      setBusy(false)
    }
  }

  const [untilMonth, untilDay] = form.until.split('-')
  const maxDayForMonth = (m: string) => (m === '02' ? 28 : 31)
  const dayOptions = Array.from({ length: maxDayForMonth(untilMonth || '01') }, (_, i) => {
    const d = String(i + 1).padStart(2, '0')
    return { value: d, label: String(i + 1) }
  })

  return <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void save() }}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Atur siapa yang mendapat poin, cara menghitung, dan masa berlakunya.</p>
      <div className="flex items-center gap-3">
        {dirty && <span className="text-xs text-amber-700 dark:text-amber-400" role="status">Ada perubahan belum disimpan</span>}
        <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Aturan'}</Button>
      </div>
    </div>

    {initial.countJob && <Alert>
      <AlertDescription className="space-y-2">
        <p className="font-medium">Menghitung belanja sejak {dateLabel(initial.countJob.fromDay)}…</p>
        <p className="text-sm">
          {formatNumber(initial.countJob.doneTotal)}{initial.countJob.total !== null ? ` dari ${formatNumber(initial.countJob.total)}` : ''} order selesai
          {' · '}Hari ini: {formatNumber(initial.countJob.doneToday)} / {formatNumber(initial.countJob.dailyLimit)} order.
        </p>
        {initial.countJob.total !== null && initial.countJob.total > 0 && <div
          role="progressbar"
          aria-label="Kemajuan penghitungan belanja"
          aria-valuemin={0}
          aria-valuemax={initial.countJob.total}
          aria-valuenow={Math.min(initial.countJob.doneTotal, initial.countJob.total)}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, Math.round((initial.countJob.doneTotal / initial.countJob.total) * 100))}%` }} />
        </div>}
      </AlertDescription>
    </Alert>}

    {!initial.countJob && initial.countStopped && <Alert>
      <AlertDescription>
        <p>
          Penghitungan belanja sejak {dateLabel(initial.countStopped.fromDay)} sebelumnya terhenti
          {initial.countStopped.total !== null
            ? ` (${formatNumber(initial.countStopped.doneTotal)} dari ${formatNumber(initial.countStopped.total)} order).`
            : ` (${formatNumber(initial.countStopped.doneTotal)} order).`}
          {' '}Pilih <strong>1 Januari {year}</strong> pada bagian &ldquo;Hitung belanja sejak&rdquo; lalu tekan Simpan Aturan untuk melanjutkannya.
        </p>
      </AlertDescription>
    </Alert>}

    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader><CardTitle>Status</CardTitle></CardHeader>
          <CardContent>
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <div>
                <p className="font-medium">Aktifkan Poin Loyalitas</p>
                <p className="text-sm text-muted-foreground">
                  {form.use === 'balance'
                    ? 'Jika dimatikan, poin disembunyikan dari pelanggan. Order yang dibayar saat aktif tetap mendapat poin saat siap.'
                    : 'Jika dimatikan, poin dan hadiah disembunyikan dari pelanggan. Order yang dibayar saat aktif tetap mendapat poin saat siap.'}
                </p>
              </div>
              <Switch checked={form.enabled} onCheckedChange={(checked) => set('enabled', checked)} aria-label="Aktifkan Poin Loyalitas" />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Siapa yang mendapat poin</CardTitle><CardDescription>Hanya pelanggan bertipe Bisa Login yang dapat mengumpulkan poin.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="points-for" className="mt-0.5 size-4 accent-primary" checked={form.for === 'all'} onChange={() => set('for', 'all')} />
              <span><span className="block font-medium">Semua pelanggan yang bisa login</span><span className="block text-muted-foreground">Termasuk pelanggan biasa dan semua grup reseller.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="points-for" className="mt-0.5 size-4 accent-primary" checked={Array.isArray(form.for)} onChange={() => set('for', Array.isArray(form.for) ? form.for : [])} />
              <span><span className="block font-medium">Grup tertentu</span><span className="block text-muted-foreground">Pilih grup reseller dan/atau pelanggan tanpa grup.</span></span>
            </label>
            {Array.isArray(form.for) && <div className="ml-6 space-y-2 rounded-md border p-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={selectedList.includes('none')} onCheckedChange={(c) => toggleTarget('none', c === true)} />
                <span>Pelanggan tanpa grup</span>
              </label>
              {(groups ?? []).map((g) => <label key={g.id} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={selectedList.includes(g.id)} onCheckedChange={(c) => toggleTarget(g.id, c === true)} />
                <span>{g.name}</span>
              </label>)}
              {noGroupSelected && <Alert variant="destructive"><AlertDescription>Belum ada grup yang dipilih. Tidak ada pelanggan yang akan mendapat poin.</AlertDescription></Alert>}
            </div>}
            {errors.for && <p className="text-xs text-destructive">{errors.for}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Perhitungan poin</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Field id="points-per" label="Belanja per poin (Rp)" error={errors.per}
              hint={<span className="space-y-1 block"><span className="block">{form.per ? rateHint(form.per) : 'Isi kelipatan belanja bersih untuk 1 poin.'}</span>{hintNext && <span className="block text-amber-700 dark:text-amber-400">{hintNext}</span>}</span>}>
              <NumberInput id="points-per" value={form.per || null} onChange={(v) => set('per', v ?? 0)} aria-invalid={!!errors.per || undefined} />
            </Field>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Kapan poin bisa dipakai</legend>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-when" className="mt-0.5 size-4 accent-primary" checked={form.when === 'arrived'} onChange={() => set('when', 'arrived' as PointsWhen)} />
                <span><span className="block font-medium">Setelah pesanan sampai</span><span className="block text-muted-foreground">Lebih aman dari pembatalan atau retur.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-when" className="mt-0.5 size-4 accent-primary" checked={form.when === 'paid'} onChange={() => set('when', 'paid' as PointsWhen)} />
                <span><span className="block font-medium">Setelah pesanan dibayar</span><span className="block text-muted-foreground">Poin dihitung saat order berstatus terbayar.</span></span>
              </label>
            </fieldset>
            {form.when === 'paid' && form.use !== 'rewards' && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
              Perhatian: bila order direfund setelah poin menjadi saldo, yang ditarik kembali adalah poinnya (bukan saldo pelanggan).
            </p>}
            {form.when === 'arrived' && <div className="grid gap-4 sm:grid-cols-2">
              <Field id="arrival-days" label="Anggap sampai setelah (hari)" error={errors.arrivalDays} hint="Jika resi belum ditandai sampai (3–60 hari).">
                <NumberInput id="arrival-days" value={form.arrivalDays || null} onChange={(v) => set('arrivalDays', v ?? 0)} aria-invalid={!!errors.arrivalDays || undefined} />
              </Field>
              <Field id="wait-days" label="Masa tunggu (hari)" error={errors.waitDays} hint="Tahan poin sebelum bisa ditukar (0–60 hari).">
                <NumberInput id="wait-days" value={form.waitDays} onChange={(v) => set('waitDays', v ?? 0)} aria-invalid={!!errors.waitDays || undefined} />
              </Field>
            </div>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Poin dipakai untuk</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="sr-only">Poin dipakai untuk</legend>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-use" className="mt-0.5 size-4 accent-primary" checked={form.use === 'rewards'} onChange={() => { set('use', 'rewards'); set('autoBalance', false) }} />
                <span><span className="block font-medium">Hadiah</span><span className="block text-muted-foreground">Pelanggan menukar poin dengan hadiah di tab Hadiah.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-use" className="mt-0.5 size-4 accent-primary" checked={form.use === 'balance'} onChange={() => set('use', 'balance')} />
                <span><span className="block font-medium">Saldo</span><span className="block text-muted-foreground">Poin diubah menjadi saldo belanja pelanggan.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-use" className="mt-0.5 size-4 accent-primary" checked={form.use === 'both'} onChange={() => { set('use', 'both'); set('autoBalance', false) }} />
                <span><span className="block font-medium">Hadiah dan saldo</span><span className="block text-muted-foreground">Pelanggan bebas memilih menukar hadiah atau mengubah jadi saldo.</span></span>
              </label>
              {errors.use && <p className="text-xs text-destructive">{errors.use}</p>}
            </fieldset>

            {form.use !== 'rewards' && !initial.balanceEnabled && <Alert>
              <AlertDescription>
                <p>Saldo Pelanggan sedang nonaktif, jadi penukaran poin ke saldo dijeda. Aktifkan di <AdminLink to="/admin/app/balance" className="font-medium underline">Apps &gt; Saldo Pelanggan</AdminLink>.</p>
              </AlertDescription>
            </Alert>}

            {form.use !== 'rewards' && (() => {
              const ex = pointValueExampleText(form.per || initial.per, form.pointValue || 1)
              return <div className="space-y-4">
                <Field id="points-value" label="Nilai 1 poin (Rp)" error={errors.pointValue} hint="Rp1 sampai Rp1.000.000.">
                  <NumberInput id="points-value" value={form.pointValue || null} onChange={(v) => set('pointValue', v ?? 0)} aria-invalid={!!errors.pointValue || undefined} />
                </Field>
                <p className="rounded-md bg-muted px-3 py-2 text-xs font-medium">{ex.text}</p>
                {ex.warn && <Alert variant="destructive">
                  <AlertDescription>
                    <p>Perhatian: nilai 1 poin sama dengan atau lebih besar dari belanja yang dibutuhkan (100% atau lebih). Periksa kembali sebelum menyimpan.</p>
                  </AlertDescription>
                </Alert>}
              </div>
            })()}

            {form.use === 'balance' && <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border p-3">
              <div>
                <p className="text-sm font-medium">Langsung jadi saldo</p>
                <p className="text-xs text-muted-foreground">Setiap poin baru yang siap dipakai langsung berubah menjadi saldo setelah menutup minus (jika ada). Poin lama tetap bisa diubah manual.</p>
              </div>
              <Switch checked={form.autoBalance} onCheckedChange={(checked) => set('autoBalance', checked)} aria-label="Langsung jadi saldo" />
            </label>}
            {errors.autoBalance && <p className="text-xs text-destructive">{errors.autoBalance}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Masa berlaku</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="sr-only">Masa berlaku poin</legend>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-yearly" className="mt-0.5 size-4 accent-primary" checked={form.yearly} onChange={() => set('yearly', true)} />
                <span><span className="block font-medium">Tahunan</span><span className="block text-muted-foreground">Poin satu tahun dapat ditukar sampai tanggal yang ditentukan tahun berikutnya.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="radio" name="points-yearly" className="mt-0.5 size-4 accent-primary" checked={!form.yearly} onChange={() => set('yearly', false)} />
                <span><span className="block font-medium">Tidak hangus</span><span className="block text-muted-foreground">Poin terus terkumpul selama program berjalan.</span><span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">Catatan: aturan Bank Indonesia meminta poin toko punya masa berlaku dan tidak ditukar menjadi rupiah. Sebaiknya periksa pilihan ini dengan penasihat Anda.</span></span>
              </label>
              {errors.yearly && <p className="text-xs text-destructive">{errors.yearly}</p>}
            </fieldset>
            {form.yearly && <div className="space-y-1.5">
              <Label htmlFor="until-month">Berlaku sampai (tahun berikutnya)</Label>
              <div className="grid max-w-xs grid-cols-2 gap-2">
                <Select id="until-day" aria-label="Tanggal berlaku sampai" value={untilDay || '31'} options={dayOptions} onChange={(d) => set('until', `${untilMonth || '01'}-${d}`)} />
                <Select id="until-month" aria-label="Bulan berlaku sampai" value={untilMonth || '01'}
                  options={[{ value: '01', label: 'Januari' }, { value: '02', label: 'Februari' }, { value: '03', label: 'Maret' }]}
                  onChange={(m) => {
                    const max = maxDayForMonth(m)
                    const nextDay = Math.min(Number(untilDay || '1'), max)
                    set('until', `${m}-${String(nextDay).padStart(2, '0')}`)
                  }} />
              </div>
              <p className="text-xs text-muted-foreground">Termasuk tanggal {monthDayLabel(form.until)} sepanjang hari.</p>
              {hintNext && <p className="text-xs text-amber-700 dark:text-amber-400">{hintNext}</p>}
              {errors.until && <p className="text-xs text-destructive">{errors.until}</p>}
            </div>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Hitung belanja sejak</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Order yang sudah dibayar sejak tanggal itu dihitung dengan aturan yang berlaku sekarang, termasuk order yang dulu tidak mendapat poin. Order yang sudah mendapat poin tetap mendapatkannya.</p>
            {hasStoredOtherFrom && <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="points-from" className="mt-0.5 size-4 accent-primary" checked={form.from === initial.from} onChange={() => set('from', initial.from)} />
              <span><span className="block font-medium">Tetap sejak {dateLabel(initial.from)}</span><span className="block text-muted-foreground">Tanggal mulai yang sudah tersimpan sebelumnya.</span></span>
            </label>}
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="points-from" className="mt-0.5 size-4 accent-primary" checked={form.from === initial.today} onChange={() => set('from', initial.today)} />
              <span><span className="block font-medium">Hari ini ({dateLabel(initial.today)})</span><span className="block text-muted-foreground">Mulai menghitung order yang dibayar mulai hari ini.</span></span>
            </label>
            {yearStart !== initial.today && <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="points-from" className="mt-0.5 size-4 accent-primary" checked={form.from === yearStart} onChange={() => set('from', yearStart)} />
              <span><span className="block font-medium">1 Januari {year}</span><span className="block text-muted-foreground">Order terbayar sejak awal tahun dihitung bertahap.</span></span>
            </label>}
            {showJanPreview && preview && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              {countEstimateText(preview)}
              {form.use === 'balance' && form.autoBalance && initial.balanceEnabled && ' Karena Langsung jadi saldo aktif, poin yang dihitung akan langsung masuk ke saldo pelanggan.'}
            </p>}
            {errors.from && <p className="text-xs text-destructive">{errors.from}</p>}
          </CardContent>
        </Card>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Periode berjalan">
          {initial.period ? <>
            <p className="text-sm font-medium">{periodLabel(initial.period)}</p>
            <p className="text-sm text-muted-foreground">Belanja per poin: {rupiah(initial.period.rupiahPerPoint)}.</p>
            {initial.period.hasEntries && <p className="text-xs text-muted-foreground">Perubahan belanja per poin dan tanggal berlaku sampai hanya diterapkan pada periode baru agar hitungan pelanggan yang sudah punya poin tetap konsisten.</p>}
          </> : <p className="text-sm text-muted-foreground">Periode otomatis dibuat saat order pertama yang memenuhi syarat dihitung.</p>}
        </Side>
        <Side title="Cara hitung poin">
          <p className="text-sm text-muted-foreground">{pointsExampleHint(form.per || initial.per)}</p>
        </Side>
      </aside>
    </div>
    <ConfirmDialog
      open={confirmWarning !== null}
      onOpenChange={(open) => { if (!open && !busy) setConfirmWarning(null) }}
      title="Konfirmasi perubahan poin ke saldo"
      description={confirmWarning ?? ''}
      confirmLabel="Ya, Simpan"
      onConfirm={async () => { await save(true) }}
    />
  </form>
}

function RewardsTab() {
  const qc = useQueryClient()
  const { data, error, refetch } = useQuery<RewardView[]>({ queryKey: [REWARDS_API] })
  const [editing, setEditing] = useState<RewardView | 'new' | null>(null)
  const [deleting, setDeleting] = useState<RewardView | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  const list = data ?? []

  async function move(index: number, delta: -1 | 1) {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= list.length || busyId !== null) return
    const reordered = [...list]
    const [item] = reordered.splice(index, 1)
    reordered.splice(nextIdx, 0, item!)
    setBusyId(item!.id)
    try {
      await request(`${REWARDS_API}/order`, 'POST', { ids: reordered.map((r) => r.id) })
      await qc.invalidateQueries({ queryKey: [REWARDS_API] })
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal mengubah urutan hadiah.')
      await refetch()
    } finally {
      setBusyId(null)
    }
  }

  async function toggleVisible(reward: RewardView) {
    if (busyId !== null) return
    setBusyId(reward.id)
    try {
      await request(`${REWARDS_API}/${reward.id}`, 'PUT', {
        name: reward.name,
        points: reward.points,
        description: reward.description,
        image: reward.image,
        stock: reward.stock,
        seenStock: reward.stock,
        visible: !reward.visible,
        requires: reward.requires,
      })
      toast.success(reward.visible ? 'Hadiah disembunyikan.' : 'Hadiah ditampilkan.')
      await refetch()
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal memperbarui hadiah.')
      await refetch()
    } finally {
      setBusyId(null)
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Kelola daftar hadiah yang dapat ditukar pelanggan dengan poin.</p>
      <Button onClick={() => setEditing('new')}><Plus />Tambah Hadiah</Button>
    </div>

    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data ? <p role="status" className="text-sm text-muted-foreground">Memuat daftar hadiah…</p>
      : list.length === 0 ? <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Belum ada hadiah. Tambahkan hadiah pertama agar pelanggan bisa menukar poin.</CardContent></Card>
      : <ul className="divide-y rounded-xl border bg-card">
        {list.map((r, i) => <li key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
            {r.image ? <img src={`/media/${r.image}`} alt={r.name} className="size-14 shrink-0 rounded-md border object-cover" />
              : <span className="grid size-14 shrink-0 place-items-center rounded-md border bg-muted text-muted-foreground"><ImageOff className="size-5" /></span>}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="wrap-anywhere font-medium">{r.name}</p>
                {!r.visible && <Badge variant="secondary">Disembunyikan</Badge>}
              </div>
              <p className="wrap-anywhere text-xs text-muted-foreground">
                {formatNumber(r.points)} poin · Stok: {r.stock === null ? 'Tak terbatas' : formatNumber(r.stock)} · {REQUIRES_LABELS[r.requires]}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-1 border-t pt-2 sm:shrink-0 sm:border-0 sm:pt-0">
            <Button type="button" size="icon" variant="ghost" disabled={i === 0 || busyId !== null} aria-label={`Naikkan ${r.name}`} onClick={() => void move(i, -1)}><ArrowUp /></Button>
            <Button type="button" size="icon" variant="ghost" disabled={i === list.length - 1 || busyId !== null} aria-label={`Turunkan ${r.name}`} onClick={() => void move(i, 1)}><ArrowDown /></Button>
            <Button type="button" size="icon" variant="ghost" disabled={busyId !== null} aria-label={r.visible ? `Sembunyikan ${r.name}` : `Tampilkan ${r.name}`} onClick={() => void toggleVisible(r)}>
              {r.visible ? <Eye /> : <EyeOff />}
            </Button>
            <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}><Pencil /></Button>
            <Button type="button" size="icon" variant="ghost" className="text-destructive" disabled={r.hasRequests} title={r.hasRequests ? 'Hadiah sudah pernah ditukar. Sembunyikan saja.' : 'Hapus hadiah'}
              aria-label={`Hapus ${r.name}`} onClick={() => setDeleting(r)}><Trash2 /></Button>
          </div>
        </li>)}
      </ul>}

    {editing && <RewardDialog reward={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refetch() }} />}
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive
      title={`Hapus ${deleting?.name ?? 'hadiah'}?`} confirmLabel="Hapus"
      description="Hadiah yang dihapus tidak bisa dikembalikan."
      onConfirm={async () => {
        await request(`${REWARDS_API}/${deleting!.id}`, 'DELETE')
        toast.success('Hadiah dihapus.')
        await refetch()
      }} />
  </div>
}

function RewardDialog({ reward, onClose, onSaved }: { reward: RewardView | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(reward?.name ?? '')
  const [points, setPoints] = useState<number | null>(reward?.points ?? 10)
  const [description, setDescription] = useState(reward?.description ?? '')
  const [images, setImages] = useState<string[]>(reward?.image ? [reward.image] : [])
  const [limitStock, setLimitStock] = useState(reward?.stock !== null && reward?.stock !== undefined)
  const [stock, setStock] = useState<number | null>(reward?.stock ?? 10)
  const [seenStock, setSeenStock] = useState<number | null>(reward?.stock ?? null)
  const [visible, setVisible] = useState(reward?.visible ?? true)
  const [requires, setRequires] = useState<RewardRequires>(reward?.requires ?? 'none')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [conflict, setConflict] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshingStock, setRefreshingStock] = useState(false)

  async function refreshLatestStock() {
    if (!reward || refreshingStock) return
    setRefreshingStock(true)
    try {
      const latest = await request<RewardView[]>(REWARDS_API)
      const fresh = latest.find((r) => r.id === reward.id)
      if (!fresh) {
        setConflict('Hadiah ini sudah dihapus. Tutup formulir untuk memuat ulang daftar.')
        return
      }
      setSeenStock(fresh.stock)
      setLimitStock(fresh.stock !== null)
      setStock(fresh.stock ?? 0)
      setConflict('')
      toast.success(`Stok terbaru dimuat: ${fresh.stock === null ? 'Tak terbatas' : formatNumber(fresh.stock)}.`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal memuat stok terbaru.')
    } finally {
      setRefreshingStock(false)
    }
  }

  async function submit() {
    if (busy) return
    setBusy(true); setErrors({}); setConflict('')
    try {
      const body = {
        name,
        points: points ?? 0,
        description,
        image: images[0] ?? null,
        stock: limitStock ? (stock ?? 0) : null,
        visible,
        requires,
        ...(reward ? { seenStock } : {}),
      }
      if (reward) await request(`${REWARDS_API}/${reward.id}`, 'PUT', body)
      else await request(REWARDS_API, 'POST', body)
      toast.success(reward ? 'Hadiah disimpan.' : 'Hadiah ditambahkan.')
      onSaved()
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) {
        setConflict(failure.message || 'Jumlah stok baru saja berubah. Periksa stok terbaru lalu simpan lagi.')
      } else {
        const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
        if (fields) setErrors(fields)
        toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan hadiah.')
      }
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
      <DialogHeader className="border-b px-6 py-4">
        <DialogTitle>{reward ? 'Edit Hadiah' : 'Tambah Hadiah'}</DialogTitle>
        <DialogDescription>Atur poin, stok, dan data yang diperlukan saat pelanggan menukar hadiah ini.</DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {conflict && <Alert variant="destructive" role="alert">
          <AlertDescription className="space-y-2">
            <p>{conflict}</p>
            {reward && <Button type="button" size="sm" variant="outline" disabled={refreshingStock} onClick={() => void refreshLatestStock()}>
              {refreshingStock ? 'Memuat…' : 'Muat stok terbaru'}
            </Button>}
          </AlertDescription>
        </Alert>}
        <Field id="reward-name" label="Nama hadiah" error={errors.name}>
          <Input id="reward-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name || undefined} />
        </Field>
        <Field id="reward-points" label="Harga poin" error={errors.points}>
          <NumberInput id="reward-points" value={points} onChange={setPoints} aria-invalid={!!errors.points || undefined} />
        </Field>
        <Field id="reward-desc" label="Keterangan" error={errors.description}>
          <Textarea id="reward-desc" className="field-sizing-fixed" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="space-y-1.5">
          <Label>Gambar hadiah (opsional)</Label>
          <ImagesField max={1} value={images} onChange={setImages} disabled={busy} error={errors.image} />
        </div>
        <div className="space-y-2 rounded-md border p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <Checkbox checked={limitStock} onCheckedChange={(c) => setLimitStock(c === true)} />
            <span>Batasi stok hadiah</span>
          </label>
          {limitStock && <Field id="reward-stock" label="Jumlah stok" error={errors.stock}>
            <NumberInput id="reward-stock" value={stock} onChange={setStock} aria-invalid={!!errors.stock || undefined} />
          </Field>}
          {errors.seenStock && <p className="text-xs text-destructive">{errors.seenStock}</p>}
        </div>
        <Field id="reward-requires" label="Data yang diminta saat menukar" error={errors.requires} hint="Toko tidak meminta foto KTP atau KK.">
          <Select id="reward-requires" value={requires}
            options={(['none', 'bank', 'address'] as RewardRequires[]).map((value) => ({ value, label: REQUIRES_LABELS[value] }))}
            onChange={(v) => setRequires(v as RewardRequires)} />
          {requires === 'bank' && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Catatan: aturan Bank Indonesia meminta poin toko punya masa berlaku dan tidak ditukar menjadi rupiah. Sebaiknya periksa hadiah berupa transfer rekening ini dengan penasihat Anda.</p>}
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={visible} onCheckedChange={(c) => setVisible(c === true)} />
          <span>Tampilkan hadiah ke pelanggan</span>
        </label>
        </div>
        <DialogFooter className="border-t px-6 py-4">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Hadiah'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function ScheduleTab({ settings }: { settings: PointSettingsView }) {
  const { data, error, refetch } = useQuery<{ mode: RewardScheduleMode; yearMax: number; windows: RewardWindowView[] }>({ queryKey: [SCHEDULE_API] })
  const [mode, setMode] = useState<RewardScheduleMode>('always')
  const [yearMax, setYearMax] = useState<number | null>(0)
  const [synced, setSynced] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<RewardWindowView | 'new' | null>(null)
  const [deleting, setDeleting] = useState<RewardWindowView | null>(null)

  useEffect(() => {
    if (data && !synced) {
      setMode(data.mode)
      setYearMax(data.yearMax)
      setSynced(true)
    }
  }, [data, synced])

  async function saveSchedule() {
    if (saving) return
    setSaving(true); setErrors({})
    try {
      await request(SCHEDULE_API, 'PUT', { mode, yearMax: yearMax ?? 0 })
      toast.success('Pengaturan jadwal disimpan.')
      await refetch()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan jadwal.')
    } finally {
      setSaving(false)
    }
  }

  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat jadwal penukaran…</p>

  return <div className="space-y-6">
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void saveSchedule() }}>
      <Card>
        <CardHeader>
          <CardTitle>Kapan pelanggan bisa menukar poin</CardTitle>
          <CardDescription>Atur apakah penukaran dibuka sepanjang waktu atau hanya di tanggal tertentu.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="sr-only">Jadwal penukaran</legend>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="schedule-mode" className="mt-0.5 size-4 accent-primary" checked={mode === 'always'} onChange={() => setMode('always')} />
              <span><span className="block font-medium">Kapan saja</span><span className="block text-muted-foreground">Pelanggan boleh menukar poin selama poinnya cukup dan stok tersedia.</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="radio" name="schedule-mode" className="mt-0.5 size-4 accent-primary" checked={mode === 'windows'} onChange={() => setMode('windows')} />
              <span><span className="block font-medium">Berdasarkan jadwal</span><span className="block text-muted-foreground">Penukaran hanya dibuka pada jadwal di bawah ini.</span></span>
            </label>
          </fieldset>
          {mode === 'windows' && data.windows.length === 0 && <Alert variant="destructive">
            <AlertDescription>Belum ada jadwal penukaran. Saat ini pelanggan belum bisa menukar poin.</AlertDescription>
          </Alert>}
          {mode === 'windows' && data.windows.length > 0 && settings.period?.usableUntil && !data.windows.some((w) => w.periodId === settings.period!.id && w.lastDay >= settings.today && w.firstDay <= settings.period!.usableUntil!) && <Alert>
            <AlertDescription>Tidak ada jadwal penukaran yang dibuka sebelum Berlaku sampai ({dateLabel(settings.period.usableUntil)}) untuk {periodLabel(settings.period)}.</AlertDescription>
          </Alert>}
          <Field id="year-max" label="Maksimal penukaran per pelanggan per tahun" error={errors.yearMax}
            hint="Isi 0 untuk tanpa batas. Batas ini menghitung jumlah permintaan penukaran, bukan jumlah barang.">
            <NumberInput id="year-max" value={yearMax} onChange={setYearMax} className="max-w-xs" aria-invalid={!!errors.yearMax || undefined} />
          </Field>
          <div>
            <Button type="submit" disabled={saving}>{saving ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Pengaturan Jadwal'}</Button>
          </div>
        </CardContent>
      </Card>
    </form>

    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Daftar jadwal penukaran</CardTitle>
          <CardDescription>Batas per jadwal menghitung jumlah permintaan penukaran, bukan jumlah barang.</CardDescription>
        </div>
        <Button onClick={() => setEditing('new')}><Plus />Tambah Jadwal</Button>
      </CardHeader>
      <CardContent>
        {data.windows.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada jadwal penukaran.</p>
          : <ul className="divide-y rounded-lg border">
            {data.windows.map((w) => <li key={w.id} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="wrap-anywhere font-medium">{w.name}</p>
                <p className="wrap-anywhere text-xs text-muted-foreground">
                  {dateLabel(w.firstDay)} – {dateLabel(w.lastDay)} · {periodLabel({ firstDay: w.periodFirstDay, lastDay: w.periodLastDay, usableUntil: w.periodUsableUntil })}
                  {' · '}{w.maxPerCustomer === null ? 'Tanpa batas per pelanggan' : `Maks. ${formatNumber(w.maxPerCustomer)} permintaan/pelanggan`}
                </p>
              </div>
              <div className="flex items-center justify-end gap-1 border-t pt-2 sm:shrink-0 sm:border-0 sm:pt-0">
                <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${w.name}`} onClick={() => setEditing(w)}><Pencil /></Button>
                <Button type="button" size="icon" variant="ghost" className="text-destructive" disabled={w.hasRequests}
                  title={w.hasRequests ? 'Jadwal sudah punya penukaran.' : 'Hapus jadwal'} aria-label={`Hapus ${w.name}`} onClick={() => setDeleting(w)}><Trash2 /></Button>
              </div>
            </li>)}
          </ul>}
      </CardContent>
    </Card>

    {editing && <WindowDialog windowItem={editing === 'new' ? null : editing} today={settings.today} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refetch() }} />}
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive
      title={`Hapus jadwal ${deleting?.name ?? ''}?`} confirmLabel="Hapus"
      description="Jadwal yang dihapus tidak bisa dikembalikan."
      onConfirm={async () => {
        await request(`/api/admin/shopkit/reward-windows/${deleting!.id}`, 'DELETE')
        toast.success('Jadwal dihapus.')
        await refetch()
      }} />
  </div>
}

function WindowDialog({ windowItem, today, onClose, onSaved }: { windowItem: RewardWindowView | null; today: string; onClose: () => void; onSaved: () => void }) {
  const currentYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(windowItem ? Number(windowItem.periodFirstDay.slice(0, 4)) : currentYear)
  const defaults = defaultWindowDates(currentYear, today)
  const [name, setName] = useState(windowItem?.name ?? '')
  const [firstDay, setFirstDay] = useState(windowItem?.firstDay ?? defaults.firstDay)
  const [lastDay, setLastDay] = useState(windowItem?.lastDay ?? defaults.lastDay)
  const [maxPerCustomer, setMaxPerCustomer] = useState<number | null>(windowItem?.maxPerCustomer ?? null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const body = windowItem
        ? { periodId: windowItem.periodId, name, firstDay, lastDay, maxPerCustomer }
        : { periodId: null, year, name, firstDay, lastDay, maxPerCustomer }
      if (windowItem) await request(`/api/admin/shopkit/reward-windows/${windowItem.id}`, 'PUT', body)
      else await request('/api/admin/shopkit/reward-windows', 'POST', body)
      toast.success(windowItem ? 'Jadwal disimpan.' : 'Jadwal ditambahkan.')
      onSaved()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan jadwal.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] min-w-0 overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{windowItem ? 'Edit Jadwal' : 'Tambah Jadwal'}</DialogTitle>
        <DialogDescription>Batas penukaran menghitung jumlah permintaan penukaran, bukan jumlah barang.</DialogDescription>
      </DialogHeader>
      <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {!windowItem && <Field id="win-year" label="Tahun periode" error={errors.year}>
          <Select id="win-year" value={String(year)}
            options={[{ value: String(currentYear), label: `Tahun ini (${currentYear})` }, { value: String(currentYear + 1), label: `Tahun depan (${currentYear + 1})` }]}
            onChange={(v) => {
              const nextY = Number(v)
              setYear(nextY)
              const d = defaultWindowDates(nextY, today)
              setFirstDay(d.firstDay); setLastDay(d.lastDay)
            }} />
        </Field>}
        {windowItem && <p className="text-xs text-muted-foreground">{periodLabel({ firstDay: windowItem.periodFirstDay, lastDay: windowItem.periodLastDay, usableUntil: windowItem.periodUsableUntil })}</p>}
        <Field id="win-name" label="Nama jadwal" error={errors.name}>
          <Input id="win-name" value={name} maxLength={80} placeholder="mis. Penukaran Akhir Tahun" onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name || undefined} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="win-first" label="Tanggal mulai" error={errors.firstDay}>
            <Input id="win-first" type="date" value={firstDay} onChange={(e) => setFirstDay(e.target.value)} aria-invalid={!!errors.firstDay || undefined} />
          </Field>
          <Field id="win-last" label="Tanggal akhir" error={errors.lastDay}>
            <Input id="win-last" type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} aria-invalid={!!errors.lastDay || undefined} />
          </Field>
        </div>
        <Field id="win-max" label="Maksimal permintaan per pelanggan (opsional)" error={errors.maxPerCustomer} hint="Kosongkan untuk tanpa batas.">
          <NumberInput id="win-max" value={maxPerCustomer} onChange={setMaxPerCustomer} aria-invalid={!!errors.maxPerCustomer || undefined} />
        </Field>
        {errors.periodId && <p className="text-xs text-destructive">{errors.periodId}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Simpan Jadwal'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
