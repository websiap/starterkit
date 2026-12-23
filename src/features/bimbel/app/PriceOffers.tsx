/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Tags } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { gradeLabel, parseId, rupiah, type PriceOffers as Offers } from '../contract'
import { addMonths, monthLabel } from '../periods'
import { branchParam, useBranch } from './branch'
import { useDefaults } from './me'

/** The API of `Terapkan harga baru` for a branch (or all), and for a month. */
export const offersUrl = (branchId: number | null, month: string) => `/api/bimbel/price-offers?bulan=${month}${branchParam(branchId, false)}`
/** The page, limited to these students: the ones just promoted. */
export const offersPage = (studentIds: number[]) => `/app/program/harga?siswa=${studentIds.join(',')}`

/** `Terapkan harga baru`: students whose price differs from the price list. Nothing is selected at the start. */
export default function PriceOffers() {
  const { me, pusat, branchId, branch } = useBranch()
  const today = useDefaults()?.today
  const [params] = useSearchParams()
  const only = params.get('siswa')?.split(',').map(parseId) ?? null
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [chosen, setMonth] = useState('')
  const [busy, setBusy] = useState(false)
  const now = today?.slice(0, 7)
  // After a promotion the new school year's price starts next month at the earliest: this month is already billed.
  const month = chosen || (now ? addMonths(now, 1) : '')
  const manager = me?.role === 'pusat' || me?.role === 'cabang'
  const query = useQuery<Offers>({ queryKey: [offersUrl(branchId, month)], enabled: manager && month !== '' })
  if (!me || !now) return <Skeleton className="h-40 w-full" />
  if (!manager) return <EmptyState icon={Tags} title="Halaman ini bukan untuk Anda" description="Harga dikelola admin." />
  const items = (query.data?.items ?? []).filter(offer => !only || only.includes(offer.studentId))
  const ids = items.filter(offer => picked.has(offer.feeId)).map(offer => offer.feeId)
  const toggle = (id: number) => setPicked((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next })

  async function apply() {
    setBusy(true)
    try {
      const result = await request<{ applied: number; skipped: number }>(`/api/bimbel/price-offers${branchParam(branchId)}`, 'POST', { month, feeIds: ids })
      toast.success(`Harga baru untuk ${result.applied} biaya berlaku mulai ${monthLabel(month)}.`)
      if (result.skipped) toast.message(`${result.skipped} dilewati karena harganya sudah berubah.`)
      setPicked(new Set())
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menerapkan harga.') }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Terapkan harga baru" back={pusat && !only ? { to: '/app/program', label: 'Program' } : { to: '/app/siswa', label: 'Siswa' }}
        description={only ? 'Siswa yang baru naik kelas dan harganya berbeda di kelas barunya.' : `${branch?.name ?? 'Semua cabang'}. Siswa yang harganya berbeda dari daftar harga.`} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2" htmlFor="offer-month">Berlaku mulai</label>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger id="offer-month" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{Array.from({ length: 7 }, (_, i) => addMonths(now, i)).map(value => <SelectItem key={value} value={value}>{monthLabel(value)}</SelectItem>)}</SelectContent>
        </Select>
        {items.length > 0 && <><Button size="sm" variant="outline" onClick={() => setPicked(new Set(items.map(offer => offer.feeId)))}>Pilih semua</Button><Button size="sm" variant="outline" disabled={!ids.length} onClick={() => setPicked(new Set())}>Kosongkan</Button></>}
      </div>
      {!query.data ? query.error ? <p className="text-sm text-destructive">{query.error.message}</p> : <Skeleton className="h-40 w-full" /> : items.length === 0 ? (
        <EmptyState icon={Tags} title="Semua harga sudah sesuai" description={`Tidak ada siswa yang harganya berbeda dari daftar harga ${monthLabel(month)}.`} />
      ) : <>
        <ul className="divide-y rounded-lg border" aria-label="Siswa dengan harga berbeda">
          {items.map((offer) => {
            const more = offer.newAmount > offer.oldAmount
            return (
              <li key={offer.feeId}><label className="flex cursor-pointer items-start gap-3 px-4 py-3 text-sm">
                <Checkbox className="mt-0.5" checked={picked.has(offer.feeId)} onCheckedChange={() => toggle(offer.feeId)} />
                <span className="min-w-0 flex-1"><span className="font-medium">{offer.studentName}</span><span className="block text-xs text-muted-foreground">{gradeLabel(offer.grade)}{!branchId && ` · ${offer.branchName}`} · {offer.feeName}, {offer.programName}</span></span>
                <span className="text-right whitespace-nowrap tabular-nums"><span className="font-medium">{rupiah(offer.newAmount)}</span><span className="block text-xs text-muted-foreground">dari {rupiah(offer.oldAmount)}</span>
                  <span className={more ? 'block text-xs text-amber-700' : 'block text-xs text-success'}>{more ? 'naik' : 'turun'} {rupiah(Math.abs(offer.newAmount - offer.oldAmount))}</span></span>
              </label></li>
            )
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-3"><Button disabled={!ids.length || busy} onClick={() => void apply()}>{busy ? 'Menerapkan…' : ids.length ? `Terapkan ${ids.length} harga` : 'Pilih siswa dulu'}</Button><span className="text-sm text-muted-foreground">Yang tidak dipilih tetap memakai harga sekarang.</span></div>
      </>}
      <p className="text-xs text-muted-foreground">Tagihan yang sudah terbit dan periode sebelum bulan yang dipilih tidak berubah. Cicilan tidak ada di sini karena totalnya sudah disepakati.</p>
    </div>
  )
}
