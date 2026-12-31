/** @jsxImportSource react */
// Apps > Saldo Pelanggan (`/admin/app/balance`): on/off switch, Masa berlaku saldo (1–60 bulan),
// O(1) total held (always shown even while off), expiring in 30 days, paged customers, monthly in/out, and Cocokkan.
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronLeft, ChevronRight, Loader2, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  BALANCE_KIND_LABELS,
  BALANCE_MONTHS_MAX,
  BALANCE_MONTHS_MIN,
  formatBalanceDate,
  isBalanceExpired,
  type BalanceOverview,
  type BalanceReconcileResult,
} from '@/features/shopkit/balance-contract'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Switch } from '@/ui/components/switch'
import { PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { allowed, refreshAccess } from '../access-client'
import { Field } from './fields'
import { NumberInput, parseWholeInput } from './NumberInput'
import { AdminLink } from './RequireAccess'
import { APP_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/balance'

function monthLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym
  return new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export default function BalanceSettings() {
  const queryClient = useQueryClient()
  const canManage = allowed('balance.manage')
  const [page, setPage] = useState(1)
  const [saving, setSaving] = useState(false)
  const [months, setMonths] = useState<number | null>(12)
  const [monthsError, setMonthsError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [reconcile, setReconcile] = useState<BalanceReconcileResult | null>(null)

  const { data, isLoading, error } = useQuery<BalanceOverview>({
    queryKey: [`${API}/overview`, page],
    queryFn: () => request<BalanceOverview>(`${API}/overview?page=${page}&size=20`),
  })

  useEffect(() => {
    if (data) setMonths(data.months)
  }, [data?.months])

  async function save(enabled: boolean, nextMonths?: number, allowPartial?: boolean) {
    if (saving) return
    setSaving(true)
    try {
      await request(API, 'PUT', {
        enabled,
        ...(nextMonths !== undefined ? { months: nextMonths } : {}),
        ...(allowPartial !== undefined ? { allowPartial } : {}),
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [`${API}/overview`] }),
        refreshAccess(),
      ])
      toast.success(
        allowPartial !== undefined
          ? (allowPartial ? 'Pembayaran sebagian diaktifkan.' : 'Pembayaran sebagian dimatikan.')
          : nextMonths !== undefined
            ? 'Masa berlaku saldo disimpan.'
            : enabled
              ? 'Saldo Pelanggan diaktifkan.'
              : 'Saldo Pelanggan dimatikan. Saldo yang sudah ada tetap tersimpan dan tidak kedaluwarsa.',
      )
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 422) {
        const msg = (failure.data as { errors?: { months?: string } } | null)?.errors?.months
        if (msg) setMonthsError(msg)
      }
      toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan pengaturan.')
    } finally {
      setSaving(false)
    }
  }

  async function saveMonths(form: HTMLFormElement) {
    if (!data || saving) return
    const raw = (form.elements.namedItem('months') as HTMLInputElement | null)?.value ?? ''
    const parsed = parseWholeInput(raw, { negative: false })
    if (parsed.error) { setMonthsError(parsed.error); return }
    if (parsed.value === null || parsed.value < BALANCE_MONTHS_MIN || parsed.value > BALANCE_MONTHS_MAX) {
      setMonthsError(`Isi masa berlaku antara ${BALANCE_MONTHS_MIN} sampai ${BALANCE_MONTHS_MAX} bulan.`)
      return
    }
    setMonthsError(null)
    await save(data.enabled, parsed.value)
  }

  async function runReconcile() {
    if (checking) return
    setChecking(true)
    try {
      const result = await request<BalanceReconcileResult>(`${API}/reconcile`, 'POST', {})
      setReconcile(result)
      if (result.ok) toast.success('Semua catatan saldo cocok.')
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal mencocokkan saldo.')
    } finally {
      setChecking(false)
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.customers.total / data.customers.pageSize)) : 1

  return <div className="space-y-6">
    <PageHeader title="Saldo Pelanggan" description="Saldo akun dalam rupiah untuk pelanggan yang bisa login. Pembelian saldo dan penarikan tunai tidak tersedia." />
    <SectionNav links={APP_LINKS} label="Apps" />

    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error instanceof Error ? error.message : 'Gagal memuat Saldo Pelanggan.'}</AlertDescription></Alert>
      : isLoading || !data ? <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : <>
        <Card>
          <CardContent className="space-y-5 pt-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <label htmlFor="balance-enabled" className="block font-medium">Aktifkan Saldo Pelanggan</label>
                <p className="text-sm text-muted-foreground">
                  Saat dimatikan, saldo tidak bisa ditambah atau dipakai dan tidak kedaluwarsa. Saat diaktifkan lagi, saldo yang sudah ada mendapat masa berlaku minimal 30 hari.
                </p>
              </div>
              <Switch id="balance-enabled" checked={data.enabled} disabled={saving || !canManage} onCheckedChange={(on) => void save(on)} />
            </div>
            <div className="flex flex-wrap items-start justify-between gap-4 border-t pt-5">
              <div className="min-w-0 flex-1 space-y-1">
                <label htmlFor="balance-partial" className="block font-medium">Ijinkan pembayaran sebagian di checkout</label>
                <p className="text-sm text-muted-foreground">
                  Jika saldo pelanggan lebih kecil dari total, pelanggan bisa mencentang untuk memotong sisa bayar dengan saldo.
                </p>
              </div>
              <Switch id="balance-partial" checked={data.allowPartial} disabled={saving || !canManage} onCheckedChange={(on) => void save(data.enabled, undefined, on)} />
            </div>
            <form className="flex flex-wrap items-end gap-3 border-t pt-5" onSubmit={(e) => { e.preventDefault(); void saveMonths(e.currentTarget) }}>
              <div className="w-full max-w-xs">
                <Field id="balance-months" label="Masa berlaku saldo (bulan)" error={monthsError ?? undefined} hint="Berlaku mulai saldo baru yang masuk (1–60 bulan). Tanggal saldo yang sudah ada tidak berubah.">
                  <NumberInput id="balance-months" name="months" strict value={months} disabled={!canManage} onChange={(v) => { setMonths(v); if (monthsError) setMonthsError(null) }} onError={setMonthsError} aria-invalid={!!monthsError || undefined} />
                </Field>
              </div>
              {canManage && <Button type="submit" variant="outline" disabled={saving}>{saving && <Loader2 className="animate-spin" />}Simpan Masa Berlaku</Button>}
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total saldo yang dipegang pelanggan</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{rupiah(data.totalHeld)}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {formatNumber(data.customerCount)} pelanggan memiliki saldo di atas Rp0.
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Akan hangus (30 hari)</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{rupiah(data.expiring30.amount)}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {data.enabled
                ? `${formatNumber(data.expiring30.count)} pelanggan berakhir dalam 30 hari ke depan.`
                : 'Dijeda selama Saldo Pelanggan dimatikan.'}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Pemeriksaan catatan</CardDescription>
              <CardTitle className="text-base">Cocokkan saldo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">Menghitung ulang seluruh catatan saldo dan membandingkannya dengan ringkasan tanpa mengubah data.</p>
              {canManage && <Button variant="outline" size="sm" disabled={checking} onClick={() => void runReconcile()}>
                {checking && <Loader2 className="animate-spin" />}Cocokkan
              </Button>}
            </CardContent>
          </Card>
        </div>

        {reconcile && (reconcile.ok
          ? <Alert role="status"><CheckCircle2 /><AlertTitle>Semua saldo cocok</AlertTitle>
              <AlertDescription>{formatNumber(reconcile.checkedCustomers)} pelanggan dan {formatNumber(reconcile.checkedEntries)} catatan sudah diperiksa tanpa selisih.</AlertDescription></Alert>
          : <Alert variant="destructive" role="alert"><ShieldAlert /><AlertTitle>Ditemukan {reconcile.differences.length} selisih</AlertTitle>
              <AlertDescription className="w-full"><ul className="mt-1 list-disc space-y-1 pl-4 text-xs">{reconcile.differences.map((d, i) => <li key={i} className="wrap-anywhere">{d}</li>)}</ul></AlertDescription></Alert>)}

        <Card>
          <CardHeader>
            <CardTitle>Pelanggan bersaldo</CardTitle>
            <CardDescription>Urut dari saldo terbesar.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {data.customers.items.length === 0
              ? <p className="px-6 pb-6 text-sm text-muted-foreground">Belum ada pelanggan yang memiliki saldo.</p>
              : <>
                <ul className="divide-y border-t">
                  {data.customers.items.map((c) => {
                    const expired = isBalanceExpired(c.validUntil, data.today, data.enabled)
                    return <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <AdminLink className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/customer/${c.code}/detail`}>{c.name}</AdminLink>
                        <p className="truncate text-xs text-muted-foreground">{c.email || c.code}</p>
                        {c.validUntil && <p className={`text-xs ${expired ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {expired ? `Kedaluwarsa ${formatBalanceDate(c.validUntil)} (menunggu penutupan)` : `Berlaku sampai ${formatBalanceDate(c.validUntil)}`}
                        </p>}
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{rupiah(c.amount)}</span>
                    </li>
                  })}
                </ul>
                {totalPages > 1 && <div className="flex items-center justify-between border-t px-6 py-3 text-xs text-muted-foreground">
                  <span>Halaman {formatNumber(page)} dari {formatNumber(totalPages)}</span>
                  <div className="flex gap-1">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Halaman sebelumnya"><ChevronLeft className="size-4" /></Button>
                    <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Halaman berikutnya"><ChevronRight className="size-4" /></Button>
                  </div>
                </div>}
              </>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ringkasan per bulan</CardTitle>
            <CardDescription>Saldo masuk dan keluar berdasarkan jenis catatan.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {data.monthly.length === 0
              ? <p className="px-6 pb-6 text-sm text-muted-foreground">Belum ada catatan saldo.</p>
              : <div className="overflow-x-auto border-t">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="px-6 py-2.5 font-medium">Bulan</th>
                      <th className="px-3 py-2.5 font-medium">Jenis</th>
                      <th className="px-3 py-2.5 text-right font-medium">Masuk</th>
                      <th className="px-6 py-2.5 text-right font-medium">Keluar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.monthly.map((m) => <tr key={`${m.month}-${m.kind}`}>
                      <td className="whitespace-nowrap px-6 py-2.5">{monthLabel(m.month)}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{BALANCE_KIND_LABELS[m.kind] ?? m.kind}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-emerald-700 tabular-nums dark:text-emerald-400">{m.inAmount > 0 ? `+${rupiah(m.inAmount)}` : '–'}</td>
                      <td className="whitespace-nowrap px-6 py-2.5 text-right font-medium text-destructive tabular-nums">{m.outAmount > 0 ? `−${rupiah(m.outAmount)}` : '–'}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
          </CardContent>
        </Card>
      </>}
  </div>
}
