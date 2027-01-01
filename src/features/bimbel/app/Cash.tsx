/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Ban, Download, Pencil, Plus, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { MONTH_NAMES, rupiah, type CashEntry, type CashReport, type CashSource, type CashType } from '../contract'
import { branchParam, useBranch } from './branch'
import { Field } from './fields'
import { useDefaults } from './me'
import { request } from '@/ui/shared'

const FACETS: Facet[] = [{ id: 'tipe', title: 'Jenis', options: [{ value: 'masuk', label: 'Masuk' }, { value: 'keluar', label: 'Keluar' }] }]
const SOURCE: Record<CashSource, string> = { manual: 'Manual', pembayaran: 'Pembayaran', pengembalian: 'Pengembalian', pendaftaran: 'Pendaftaran' }

function CashDialog({ item, branchId, today, onClose }: { item?: CashEntry; branchId: number | null; today: string; onClose: () => void }) {
  const [type, setType] = useState<CashType>(item?.type ?? 'keluar')
  const [amount, setAmount] = useState<number | null>(item?.amount ?? null)
  const [category, setCategory] = useState(item?.category ?? '')
  const suggestions = useQuery<{ items: string[] }>({ queryKey: [`/api/bimbel/cash/categories${branchParam(item?.branchId ?? branchId)}`] })
  return (
    <FormDialog title={item ? 'Ubah catatan kas' : 'Catatan kas baru'} description="Pembayaran siswa masuk otomatis. Catat di sini hal lain seperti listrik, sewa, atau donasi."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!amount && !!category.trim()} onClose={onClose}
      onSubmit={async (data) => {
        const body = { date: data.get('date'), type, category: category.trim(), amount, note: data.get('note') }
        if (item) await request(`/api/bimbel/cash/${item.id}`, 'PUT', body); else await request(`/api/bimbel/cash${branchParam(branchId)}`, 'POST', body)
        toast.success('Catatan kas disimpan.'); onClose()
      }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal" htmlFor="cash-date"><Input id="cash-date" name="date" type="date" required defaultValue={item?.date ?? today} /></Field>
        <Field label="Jenis" htmlFor="cash-type">
          <Select value={type} onValueChange={(value) => setType(value as CashType)}>
            <SelectTrigger id="cash-type" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="keluar">Pengeluaran</SelectItem><SelectItem value="masuk">Pemasukan</SelectItem></SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="Kategori" htmlFor="cash-category"><Input id="cash-category" list="cash-categories" value={category} maxLength={60} required onChange={e => setCategory(e.target.value)} /><datalist id="cash-categories">{suggestions.data?.items.map(name => <option key={name} value={name} />)}</datalist></Field>
      <Field label="Nominal" htmlFor="cash-amount" hint="Harus lebih dari Rp 0."><NumberInput id="cash-amount" prefix="Rp" value={amount} min={1} onChange={setAmount} /></Field>
      <Field label="Catatan" htmlFor="cash-note"><Input id="cash-note" name="note" maxLength={300} defaultValue={item?.note} /></Field>
    </FormDialog>
  )
}

function Entries({ month }: { month: string }) {
  const { branchId } = useBranch()
  const defaults = useDefaults()
  const table = useDataTable<CashEntry>({ endpoint: '/api/bimbel/cash', facets: ['tipe'], defaultSort: '-date', extra: ['cabang', 'bulan'] })
  const [dialog, setDialog] = useState<{ item?: CashEntry } | null>(null)
  const [voiding, setVoiding] = useState<CashEntry | null>(null)
  const columns: Column<CashEntry>[] = [
    { id: 'date', header: 'Tanggal', sortable: true, cell: e => <span className={e.voided ? 'line-through' : ''}>{e.date}</span> },
    { id: 'category', header: 'Kategori', sortable: true, cell: e => <div className={e.voided ? 'line-through' : ''}><div className="font-medium">{e.category}</div>{e.note && <div className="text-xs text-muted-foreground">{e.note}</div>}</div> },
    ...(!branchId ? [{ id: 'branch', header: 'Cabang', cell: (e: CashEntry) => e.branchName } satisfies Column<CashEntry>] : []),
    { id: 'source', header: 'Sumber', cell: e => <Badge variant="outline">{SOURCE[e.source]}</Badge> },
    { id: 'amount', header: 'Nominal', sortable: true, className: 'text-right', cell: e => <span className={`tabular-nums ${e.voided ? 'line-through text-muted-foreground' : e.type === 'masuk' ? 'text-emerald-700' : 'text-red-700'}`}>{e.type === 'keluar' ? '−' : '+'}{rupiah(e.amount)}</span> },
  ]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input type="month" className="w-44" aria-label="Bulan" value={month} onChange={e => table.setExtra({ bulan: e.target.value })} />
        <Button onClick={() => setDialog({})} disabled={branchId === null}><Plus />Catatan baru</Button>
      </div>
      <DataTable table={table} columns={columns} facets={FACETS} rowKey={e => e.id} searchPlaceholder="Cari kategori atau catatan…" empty="Belum ada catatan kas bulan ini."
        mobileCards={(e, { actions }) => (
          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className={`min-w-0 flex-1 break-words text-sm ${e.voided ? 'line-through' : ''}`}>
                <div className="font-medium">{e.category}</div>
                {e.note && <div className="mt-0.5 text-xs text-muted-foreground">{e.note}</div>}
              </div>
              {actions && <div className="-mt-1 -mr-2 shrink-0">{actions}</div>}
            </div>
            <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
              <div className="contents">
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Tanggal</dt>
                <dd className={`min-w-0 break-words ${e.voided ? 'line-through' : ''}`}>{e.date}</dd>
              </div>
              {!branchId && (
                <div className="contents">
                  <dt className="min-w-0 truncate text-xs text-muted-foreground">Cabang</dt>
                  <dd className="min-w-0 break-words">{e.branchName}</dd>
                </div>
              )}
              <div className="contents">
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Sumber</dt>
                <dd className="min-w-0 break-words"><Badge variant="outline">{SOURCE[e.source]}</Badge></dd>
              </div>
              <div className="contents">
                <dt className="min-w-0 truncate text-xs text-muted-foreground">Nominal</dt>
                <dd className={`min-w-0 break-words font-medium tabular-nums ${e.voided ? 'line-through text-muted-foreground' : e.type === 'masuk' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>{e.type === 'keluar' ? '−' : '+'}{rupiah(e.amount)}</dd>
              </div>
            </dl>
          </div>
        )}
        actions={e => e.editable ? <RowActions label={`Aksi untuk ${e.category}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setDialog({ item: e }) }]} danger={[{ label: 'Batalkan', icon: Ban, onSelect: () => setVoiding(e) }]} /> : null} />
      {dialog && <CashDialog item={dialog.item} branchId={branchId} today={defaults?.today ?? ''} onClose={() => setDialog(null)} />}
      {voiding && (
        <FormDialog title="Batalkan catatan kas" description={`${voiding.category}, ${rupiah(voiding.amount)}. Catatan tetap tampil dicoret dan tidak dihitung di laporan.`} submit="Batalkan" busyLabel="Membatalkan…" destructive onClose={() => setVoiding(null)}
          onSubmit={async (data) => { await request(`/api/bimbel/cash/${voiding.id}`, 'DELETE', { reason: data.get('reason') }); toast.success('Catatan kas dibatalkan.'); setVoiding(null) }}>
          <Field label="Alasan (boleh kosong)" htmlFor="cash-void"><Input id="cash-void" name="reason" maxLength={300} /></Field>
        </FormDialog>
      )}
    </div>
  )
}

function Report({ month }: { month: string }) {
  const { pusat, branchId } = useBranch()
  const query = useQuery<CashReport>({ queryKey: [`/api/bimbel/cash/report?bulan=${month}${branchParam(branchId, false)}`] })
  if (query.isLoading || !query.data) return <Skeleton className="h-60 w-full" />
  const report = query.data
  const income = report.categories.filter(row => row.type === 'masuk'); const expense = report.categories.filter(row => row.type === 'keluar')
  const csv = `/api/bimbel/cash/export?bulan=${month}${branchParam(branchId, false)}`
  const section = (title: string, rows: typeof income, total: number) => (
    <section className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> : (
        <div className="overflow-x-auto rounded-lg border"><Table><TableBody>{rows.map(row => <TableRow key={row.category}><TableCell className="whitespace-normal break-words">{row.category} <span className="text-xs text-muted-foreground">({row.count})</span></TableCell><TableCell className="text-right whitespace-nowrap tabular-nums">{rupiah(row.total)}</TableCell></TableRow>)}</TableBody>
          <TableFooter><TableRow><TableCell className="font-semibold">Total</TableCell><TableCell className="text-right font-semibold whitespace-nowrap tabular-nums">{rupiah(total)}</TableCell></TableRow></TableFooter></Table></div>
      )}
    </section>
  )
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Laba rugi {MONTH_NAMES[report.month]} {report.year}</h2>
        <Button asChild variant="outline"><a href={csv} download><Download />Unduh CSV</a></Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[['Pemasukan', report.income], ['Pengeluaran', report.expense], ['Selisih', report.net]].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border p-4"><div className="text-sm text-muted-foreground">{label}</div><div className={`text-xl font-semibold tabular-nums ${label === 'Selisih' && (value as number) < 0 ? 'text-red-700' : ''}`}>{rupiah(value as number)}</div></div>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">{section('Pemasukan per kategori', income, report.income)}{section('Pengeluaran per kategori', expense, report.expense)}</div>
      {pusat && !branchId && report.branches.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Per cabang</h3>
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Cabang</TableHead><TableHead className="text-right">Masuk</TableHead><TableHead className="text-right">Keluar</TableHead><TableHead className="text-right">Selisih</TableHead></TableRow></TableHeader>
            <TableBody>{report.branches.map(row => <TableRow key={row.branchId}><TableCell className="font-medium">{row.name}</TableCell><TableCell className="text-right tabular-nums">{rupiah(row.income)}</TableCell><TableCell className="text-right tabular-nums">{rupiah(row.expense)}</TableCell><TableCell className="text-right tabular-nums">{rupiah(row.net)}</TableCell></TableRow>)}</TableBody>
            <TableFooter><TableRow><TableCell className="font-semibold">Gabungan</TableCell><TableCell className="text-right font-semibold tabular-nums">{rupiah(report.income)}</TableCell><TableCell className="text-right font-semibold tabular-nums">{rupiah(report.expense)}</TableCell><TableCell className="text-right font-semibold tabular-nums">{rupiah(report.net)}</TableCell></TableRow></TableFooter>
          </Table></div>
        </section>
      )}
    </div>
  )
}

/** Kas: the month's entries and its profit and loss. */
export default function Cash() {
  const { me } = useBranch()
  const defaults = useDefaults()
  const [params, setParams] = useSearchParams()
  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={Wallet} title="Halaman ini bukan untuk Anda" description="Kas dikelola admin." />
  const tab = params.get('tab') ?? 'kas'
  const month = params.get('bulan') || defaults?.today.slice(0, 7) || ''
  return (
    <div className="space-y-6">
      <PageHeader title="Kas" description="Pemasukan dan pengeluaran per cabang." />
      <Tabs value={tab} onValueChange={(value) => { const next = new URLSearchParams(params); next.set('tab', value); next.delete('page'); setParams(next) }}>
        <TabsList><TabsTrigger value="kas">Catatan</TabsTrigger><TabsTrigger value="laporan">Laporan</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'laporan' ? <>
        <Input type="month" className="w-44" aria-label="Bulan" value={month} onChange={e => { const next = new URLSearchParams(params); next.set('bulan', e.target.value); setParams(next) }} />
        <Report month={month} />
      </> : <Entries month={month} />}
    </div>
  )
}
