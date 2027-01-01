/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft, ChevronRight, Plus, ReceiptText, Settings2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { Skeleton } from '@/ui/components/skeleton'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'
import { MAX_AHEAD, STATE_LABEL, addMonths, longDate, monthName, rupiah, shortMonth, type Cell, type CellState, type DuesType, type Grid } from '../contract'
import { ErrorBox, Money } from './bits'
import { useMe } from './me'
import { HouseLink, PaymentForm, PaymentLines } from './pay'

export const STATE_CLASS: Record<CellState, string> = {
  belum: 'border-dashed text-muted-foreground',
  sebagian: 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  lunas: 'border-emerald-600/30 bg-emerald-600/15 text-emerald-800 dark:text-emerald-300',
  bebas: 'border-transparent bg-muted text-muted-foreground',
}

type House = Grid['rows'][number]
type Open = { house: House; month: string; label: string; index: number }

export default function Dues() {
  const { can, today } = useMe()
  const phone = useIsMobile()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [paying, setPaying] = useState<House | true | null>(null)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const typed = params.get('type') ?? '', rt = params.get('rt') ?? '', current = today.slice(0, 7), from = params.get('from') ?? addMonths(current, -5)
  const { data: grid, error } = useQuery<Grid>({ queryKey: [`/api/bukuwarga/dues?type=${typed}&from=${from}`], placeholderData: keepPreviousData, enabled: !!today })
  const set = (patch: Record<string, string>) => setParams(now => { const next = new URLSearchParams(now); for (const [key, value] of Object.entries(patch)) if (value) next.set(key, value); else next.delete(key); return next }, { replace: true })
  if (!grid) return error ? <ErrorBox message={error.message} /> : <Skeleton className="h-96 w-full" />

  const type = grid.types.find(row => row.id === grid.typeId), once = type?.kind === 'once'
  const first = phone && !once ? grid.months.length - 3 : 0, step = phone ? 3 : 6
  const months = grid.months.slice(first), words = q.trim().toLowerCase()
  const rows = grid.rows.filter(row => (!rt || row.rt === rt) && (!words || `${row.number} ${row.headName}`.toLowerCase().includes(words)))
  const monthLabel = (month: string) => once ? `${type!.name}, jatuh tempo ${longDate(type!.dueDate!)}` : `${type!.name} ${monthName(month)}`

  async function payNow(house: House, month: string, cell: Cell) {
    const key = `${house.id}:${month}`
    if (busy.has(key)) return
    setBusy(now => new Set(now).add(key))
    try {
      const paid = await request<{ id: number; number: string }>('/api/bukuwarga/payments', 'POST', { houseId: house.id, date: today, method: 'tunai', total: cell.left, lines: [{ typeId: type!.id, month: once ? null : month, amount: cell.left }] })
      toast.success(`Rumah ${house.number}: ${rupiah(cell.left)} tunai tercatat.`, {
        description: monthLabel(month), duration: 8000,
        action: { label: 'Urungkan', onClick: () => void request(`/api/bukuwarga/payments/${paid.id}/void`, 'POST', { reason: 'Diurungkan dari papan iuran' }).then(() => toast.success('Pembayaran diurungkan.'), (problem: Error) => toast.error(problem.message)) },
      })
    } catch (problem) { toast.error((problem as Error).message) }
    finally { setBusy(now => new Set([...now].filter(other => other !== key))) }
  }

  const header = <PageHeader title="Iuran" description={type && can('dues') ? 'Ketuk bulan yang belum dibayar untuk mencatat tunai hari ini. Ketuk bulan lain untuk melihat rinciannya.' : undefined}
    actions={<>
      <Button asChild variant="outline"><Link to="/app/iuran/jenis"><Settings2 />Jenis iuran</Link></Button>
      <Button asChild variant="outline"><Link to="/app/iuran/pembayaran"><ReceiptText />Pembayaran</Link></Button>
      {can('dues') && type && <Button onClick={() => setPaying(true)}><Plus />Catat pembayaran</Button>}
    </>} />
  if (!type) return <div className="space-y-6">{header}<EmptyState icon={Wallet} title="Belum ada jenis iuran" description="Buat jenis iuran dan tarifnya, misalnya iuran bulanan atau iuran 17 Agustus." action={can('dues') && <Button asChild><Link to="/app/iuran/jenis"><Plus />Buat jenis iuran</Link></Button>} /></div>

  return <div className="space-y-6">
    {header}
    <div className="flex flex-wrap items-center gap-2">
      <NativeSelect aria-label="Jenis iuran" wrapperClassName="w-full sm:w-56" value={type.id} onChange={e => set({ type: e.target.value })}>{grid.types.filter(row => !row.archived || row.id === type.id).map((row: DuesType) => <option key={row.id} value={row.id}>{row.name}</option>)}</NativeSelect>
      <Input type="search" aria-label="Cari rumah" placeholder="Cari nomor atau nama…" className="min-w-0 flex-1 max-sm:basis-full sm:max-w-64" value={q} onChange={e => setQ(e.target.value)} />
      {grid.rts.length > 1 && <NativeSelect aria-label="RT" wrapperClassName="w-36" value={rt} onChange={e => set({ rt: e.target.value })}><option value="">Semua RT</option>{grid.rts.map(name => <option key={name} value={name}>RT {name}</option>)}</NativeSelect>}
      {!once && <div className="flex items-center gap-1 sm:ml-auto">
        <Button variant="outline" size="icon" aria-label="Bulan sebelumnya" onClick={() => set({ from: addMonths(from, -step) })}><ChevronLeft /></Button>
        {from !== addMonths(current, -5) && <Button variant="outline" onClick={() => set({ from: '' })}>Bulan ini</Button>}
        <Button variant="outline" size="icon" aria-label="Bulan berikutnya" disabled={addMonths(from, 5) >= addMonths(current, MAX_AHEAD)} onClick={() => set({ from: addMonths(from, step) })}><ChevronRight /></Button>
      </div>}
    </div>
    {!grid.rows.length ? <EmptyState icon={Wallet} title="Belum ada rumah" description="Tambah rumah lebih dulu, lalu iurannya tampil di sini." /> : <div className="max-h-[75dvh] overflow-auto rounded-lg border bg-card">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]"><tr>
          <th className={cn('px-3 py-2 text-left font-medium', phone ? 'w-28' : 'w-56')}>Rumah</th>
          {months.map((month, i) => { const total = grid.totals[first + i]!; return <th key={month} className="px-1 py-2 text-center font-medium" aria-current={month === current ? 'date' : undefined}>
            <div className={cn(month === current && 'text-primary')}>{once ? longDate(type.dueDate!) : shortMonth(month)}</div><div className="text-xs font-normal text-muted-foreground">{total.paid}/{total.charged}</div></th> })}
        </tr></thead>
        <tbody>{rows.map(house => <tr key={house.id} className="border-t">
          <th scope="row" className="px-3 py-1.5 text-left font-normal"><HouseLink id={house.id} number={house.number} /><div className="truncate text-xs text-muted-foreground">{house.headName}</div></th>
          {months.map((month, i) => {
            const cell = house.cells[first + i]
            if (!cell) return <td key={month} className="px-1 py-1.5 text-center text-muted-foreground" aria-label="Tidak ditagih">–</td>
            const key = `${house.id}:${month}`, tap = cell.state === 'belum' && can('dues')
            return <td key={month} className="px-1 py-1.5 text-center">
              <button type="button" disabled={busy.has(key)} aria-label={`${house.number}, ${monthName(month)}: ${STATE_LABEL[cell.state]}${tap ? `, catat ${rupiah(cell.left)}` : ''}`}
                onClick={() => tap ? void payNow(house, month, cell) : setOpen({ house, month, label: monthLabel(month), index: first + i })}
                className={cn('inline-flex h-9 w-full max-w-28 items-center justify-center gap-1 rounded-md border text-xs font-medium transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50', STATE_CLASS[cell.state])}>
                {cell.state === 'lunas' && <Check className="size-3.5" />}{STATE_LABEL[cell.state]}
              </button>
            </td>
          })}
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">Tidak ada rumah yang cocok.</p>}
    </div>}
    <p className="text-xs text-muted-foreground">Angka di bawah bulan: rumah yang lunas dari rumah yang ditagih. Tanda – berarti tidak ditagih.</p>
    {open && (() => {
      const house = grid.rows.find(row => row.id === open.house.id) ?? open.house, cell = house.cells[open.index]
      return <DetailDrawer open onOpenChange={next => { if (!next) setOpen(null) }} title={`Rumah ${house.number}`} subtitle={open.label}
        actions={can('dues') && cell && cell.left > 0 && <Button size="sm" onClick={() => { setPaying(house); setOpen(null) }}><Plus />Catat pembayaran</Button>}>
        {cell && <dl className="mb-6 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Status</dt><dd className="font-medium">{STATE_LABEL[cell.state]}</dd></div>
          <div><dt className="text-muted-foreground">Tagihan</dt><dd><Money value={cell.cost} /></dd></div>
          <div><dt className="text-muted-foreground">Dibayar</dt><dd><Money value={cell.paid} /></dd></div>
          <div><dt className="text-muted-foreground">Sisa</dt><dd><Money value={cell.left} /></dd></div>
        </dl>}
        <h3 className="mb-3 text-sm font-medium">Pembayaran</h3>
        <PaymentLines house={house.id} cell={{ typeId: type.id, month: once ? null : open.month }} />
      </DetailDrawer>
    })()}
    {paying && <PaymentForm house={paying === true ? undefined : paying} onClose={() => setPaying(null)} />}
  </div>
}
