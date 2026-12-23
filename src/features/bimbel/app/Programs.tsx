/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, BookOpen, Lock, Pencil, Plus, Tags, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { gradeLabel, gradeRange, rupiah, type DiscountRow, type FeeItem, type FeePrice, type Program, type ProgramList } from '../contract'
import { monthLabel, planText } from '../periods'
import { branchParam, useBranch } from './branch'
import { DiscountForm, DiscountList } from './Discounts'
import { useDefaults } from './me'
import { ItemSheet, PriceDialog, ProgramDialog } from './ProgramDialogs'

type Dialog = { program?: Program } | { itemOf: Program; item?: FeeItem } | { priceOf: FeeItem; price?: FeePrice; grade?: number } | { discount?: DiscountRow; kind: 'discount' }

/** Which rows apply this month, which come later, and which a later row replaced. */
function sorted(prices: FeePrice[], month: string) {
  const later = prices.filter(price => price.validFrom.slice(0, 7) > month)
  const past = prices.filter(price => !later.includes(price))
  const applies = (price: FeePrice) => Array.from({ length: price.gradeMax - price.gradeMin + 1 }, (_, i) => price.gradeMin + i)
    .some(grade => !past.some(other => other.validFrom > price.validFrom && other.gradeMin <= grade && grade <= other.gradeMax))
  const now = past.filter(applies).sort((a, b) => a.gradeMin - b.gradeMin || b.validFrom.localeCompare(a.validFrom))
  return { now, later: later.sort((a, b) => a.validFrom.localeCompare(b.validFrom) || a.gradeMin - b.gradeMin), old: past.filter(price => !applies(price)) }
}

function ItemRow({ item, month, onEdit, onPrice }: { item: FeeItem; month: string; onEdit: () => void; onPrice: (price?: FeePrice) => void }) {
  const [removing, setRemoving] = useState<FeePrice | null>(null)
  const { now, later, old } = sorted(item.prices, month)
  const line = (price: FeePrice, since: boolean) => (
    <li key={price.id} className="flex min-h-8 items-center justify-between gap-2">
      <span>{gradeRange(price.gradeMin, price.gradeMax)}{since && <span className="text-xs text-muted-foreground"> mulai {monthLabel(price.validFrom)}</span>}</span>
      <span className="flex items-center gap-1 font-medium tabular-nums">{rupiah(price.amount)}
        {!price.used && <>
          <Button size="icon" variant="ghost" className="size-8" aria-label="Ubah harga" onClick={() => onPrice(price)}><Pencil /></Button>
          <Button size="icon" variant="ghost" className="size-8" aria-label="Hapus harga" onClick={() => setRemoving(price)}><Trash2 /></Button>
        </>}
      </span>
    </li>
  )
  return (
    <li className={item.active ? 'space-y-2 p-4' : 'space-y-2 p-4 opacity-60'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">{item.name}{!item.required && <Badge variant="outline">Pilihan</Badge>}{!item.active && <Badge variant="outline">Nonaktif</Badge>}</div>
          <p className="text-xs text-muted-foreground">{planText(item)} · kas: {item.category}{item.used && <span title="Sudah dipakai siswa: jenis tagihannya tidak bisa diubah"> · <Lock className="inline size-3" aria-hidden /> jenis terkunci</span>}</p>
        </div>
        <RowActions label={`Aksi untuk ${item.name}`} actions={[{ label: 'Tambah harga', icon: Plus, onSelect: () => onPrice() }, { label: 'Ubah komponen', icon: Pencil, onSelect: onEdit }]} />
      </div>
      {now.length ? <ul className="text-sm">{now.map(price => line(price, false))}</ul> : <p className="text-sm text-amber-700">Belum ada harga yang berlaku.</p>}
      {later.length > 0 && <ul className="rounded-md bg-muted/60 px-3 py-1 text-sm">{later.map(price => line(price, true))}</ul>}
      {old.length > 0 && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Harga lama</summary><ul>{old.map(price => <li key={price.id} className="flex justify-between py-0.5"><span>{gradeRange(price.gradeMin, price.gradeMax)}, mulai {monthLabel(price.validFrom)}</span><span>{rupiah(price.amount)}</span></li>)}</ul></details>}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title="Hapus harga ini?" description="Harga yang belum dipakai siswa bisa dihapus."
        onConfirm={async () => { await request(`/api/bimbel/fee-prices/${removing!.id}`, 'DELETE'); toast.success('Harga dihapus.') }} />
    </li>
  )
}

/** Programs, their fee items and price lists. Central admin only. */
export default function Programs() {
  const { me, pusat, branchId } = useBranch()
  const defaults = useDefaults()
  const query = useQuery<ProgramList>({ queryKey: [`/api/bimbel/programs${branchParam(branchId)}`], enabled: pusat })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [params, setParams] = useSearchParams()
  if (!me) return <Skeleton className="h-40 w-full" />
  if (!pusat) return <EmptyState icon={BookOpen} title="Halaman ini bukan untuk Anda" description="Program dan harga dikelola Admin Pusat." />
  const programs = query.data?.items ?? []
  const unpriced = query.data?.unpriced ?? []
  const month = defaults?.today.slice(0, 7) ?? '9999-12'
  const categories = [...new Set(programs.flatMap(program => program.items.map(item => item.category)))]
  const close = () => setDialog(null)
  const tab = params.get('tab') === 'diskon' ? 'diskon' : 'program'
  const toggle = async (program: Program) => {
    await request(`/api/bimbel/programs/${program.id}`, 'PUT', { name: program.name, branchId: program.branchId, active: !program.active })
    toast.success(`${program.name} ${program.active ? 'dinonaktifkan' : 'diaktifkan'}.`)
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Program" description="Yang bisa diikuti siswa dan biayanya. Harga disalin saat siswa didaftarkan, lalu tetap."
        actions={tab === 'diskon' ? <Button onClick={() => setDialog({ kind: 'discount' })}><Plus />Diskon baru</Button>
          : <><Button asChild variant="outline"><Link to="/app/program/harga"><Tags />Terapkan harga baru</Link></Button><Button onClick={() => setDialog({})}><Plus />Program baru</Button></>} />
      <Tabs value={tab} onValueChange={(value) => { const next = new URLSearchParams(params); next.set('tab', value); setParams(next) }}>
        <TabsList><TabsTrigger value="program">Program</TabsTrigger><TabsTrigger value="diskon">Diskon</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'diskon' ? <DiscountList onEdit={discount => setDialog({ kind: 'discount', discount })} /> : <>
      {unpriced.length > 0 && (
        <Alert><AlertTriangle className="size-4" /><AlertDescription>
          <span><strong>Harga belum diatur.</strong> Belum ditagih: {unpriced.slice(0, 10).map(row => `${row.studentName} (${row.feeName}, ${gradeLabel(row.grade)})`).join(', ')}{unpriced.length > 10 && ` dan ${unpriced.length - 10} lagi`}. Tambahkan harga untuk kelasnya, lalu jalankan Buat tagihan.</span>
        </AlertDescription></Alert>
      )}
      {query.isLoading ? <Skeleton className="h-60 w-full" /> : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {programs.map(program => (
            <section key={program.id} className={program.active ? 'space-y-4 rounded-lg border bg-card p-4' : 'space-y-4 rounded-lg border bg-card p-4 opacity-70'}>
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="font-semibold">{program.name} {!program.active && <Badge variant="outline">Nonaktif</Badge>}</h2>
                  <p className="text-sm text-muted-foreground">{program.branchName ?? 'Semua cabang'} · {program.students} siswa terdaftar</p></div>
                <RowActions label={`Aksi untuk ${program.name}`} actions={[
                  { label: 'Ubah program', icon: Pencil, onSelect: () => setDialog({ program }) },
                  { label: program.active ? 'Nonaktifkan' : 'Aktifkan', icon: BookOpen, onSelect: () => void toggle(program).catch((error: Error) => toast.error(error.message)) },
                ]} />
              </div>
              {program.items.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Belum ada komponen biaya.</p> : (
                <ul className="divide-y rounded-lg border">{program.items.map(item => <ItemRow key={item.id} item={item} month={month} onEdit={() => setDialog({ itemOf: program, item })}
                  onPrice={price => setDialog({ priceOf: item, price, grade: unpriced.find(row => row.feeItemId === item.id)?.grade })} />)}</ul>
              )}
              <Button size="sm" variant="outline" onClick={() => setDialog({ itemOf: program })}><Plus />Komponen biaya</Button>
            </section>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Program dan komponen tidak pernah dihapus. Yang nonaktif tidak menerima pendaftaran baru; siswa yang sudah terdaftar tetap berjalan.</p>
      </>}
      {dialog && 'itemOf' in dialog ? <ItemSheet program={dialog.itemOf} item={dialog.item} categories={categories} onClose={close} />
        : dialog && 'priceOf' in dialog ? <PriceDialog item={dialog.priceOf} price={dialog.price} grade={dialog.grade} onClose={close} />
        : dialog && 'kind' in dialog ? <DiscountForm discount={dialog.discount} onClose={close} />
        : dialog && <ProgramDialog program={dialog.program} onClose={close} />}
    </div>
  )
}
