/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Banknote, BellRing, Ban, CalendarClock, History, ReceiptText } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { MONTH_NAMES, BILL_STATUS_LABEL, gradeLabel, rupiah, type Bill, type BillStatus, type OverdueRow } from '../contract'
import { reminderMessage, waLink } from '../wa'
import { AutoBillingDialog, CancelBillDialog, GenerateDialog, HistoryDialog } from './BillDialogs'
import { branchParam, useBranch } from './branch'
import { useDefaults } from './me'
import { PaySheet } from './PaySheet'
import { Tariffs } from './Tariffs'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: (Object.keys(BILL_STATUS_LABEL) as BillStatus[]).map(value => ({ value, label: BILL_STATUS_LABEL[value] })) }]
const VARIANT: Record<BillStatus, 'default' | 'secondary' | 'outline' | 'destructive'> = { belum_bayar: 'secondary', sebagian: 'outline', lunas: 'default', batal: 'destructive' }

type PayTarget = { studentId: number; studentName: string; parentName: string; billId?: number }

function Bills({ pay }: { pay: (target: PayTarget) => void }) {
  const { pusat, branchId } = useBranch()
  const defaults = useDefaults()
  const table = useDataTable<Bill>({ endpoint: '/api/bimbel/bills', facets: ['status'], defaultSort: 'name', extra: ['cabang', 'bulan'] })
  const [dialog, setDialog] = useState<'generate' | 'auto' | { cancel: Bill } | { history: Bill } | null>(null)
  const month = table.extra.bulan || defaults?.today.slice(0, 7) || ''
  const close = () => setDialog(null)

  const columns: Column<Bill>[] = [
    { id: 'name', header: 'Siswa', sortable: true, className: 'min-w-40', cell: b => <div><div className="font-medium">{b.studentName}</div><div className="text-xs text-muted-foreground">{gradeLabel(b.grade)}{!branchId && ` · ${b.branchName}`}</div></div> },
    { id: 'amount', header: 'Tagihan', sortable: true, cell: b => <span className="tabular-nums">{rupiah(b.amount)}</span> },
    { id: 'paid', header: 'Terbayar', sortable: true, cell: b => <span className="tabular-nums">{rupiah(b.paid)}</span> },
    { id: 'left', header: 'Sisa', cell: b => <span className="tabular-nums">{rupiah(b.left)}</span> },
    { id: 'status', header: 'Status', sortable: true, cell: b => <Badge variant={VARIANT[b.status]} title={b.cancelReason ?? undefined}>{BILL_STATUS_LABEL[b.status]}</Badge> },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Input type="month" className="w-44" aria-label="Bulan" value={month} onChange={e => table.setExtra({ bulan: e.target.value })} />
        </div>
        <div className="flex gap-2">
          {pusat && <Button variant="outline" onClick={() => setDialog('auto')}><CalendarClock />Tagihan otomatis</Button>}
          <Button onClick={() => setDialog('generate')}><ReceiptText />Buat tagihan</Button>
        </div>
      </div>
      <DataTable table={table} columns={columns} facets={FACETS} rowKey={b => b.id} searchPlaceholder="Cari nama siswa…" empty="Belum ada tagihan bulan ini. Pakai Buat tagihan, atau tunggu tagihan otomatis."
        actions={b => <RowActions label={`Aksi untuk tagihan ${b.studentName}`}
          actions={[
            { label: 'Bayar', icon: Banknote, onSelect: () => pay({ studentId: b.studentId, studentName: b.studentName, parentName: b.parentName, billId: b.id }), hidden: b.status === 'lunas' || b.status === 'batal' },
            { label: 'Riwayat pembayaran', icon: History, onSelect: () => setDialog({ history: b }), hidden: b.paid === 0 },
            { label: 'Kirim pengingat WA', icon: BellRing, onSelect: () => window.open(waLink(b.parentPhone, reminderMessage(defaults?.businessName ?? '', b.studentName, [{ year: b.year, month: b.month, left: b.left }])), '_blank', 'noopener'), hidden: b.status === 'lunas' || b.status === 'batal' },
          ]}
          danger={[{ label: 'Batalkan tagihan', icon: Ban, onSelect: () => setDialog({ cancel: b }), hidden: b.status !== 'belum_bayar' }]} />} />
      {dialog === 'generate' && <GenerateDialog branchId={branchId} month={month} onClose={close} />}
      {dialog === 'auto' && <AutoBillingDialog onClose={close} />}
      {typeof dialog === 'object' && dialog && 'cancel' in dialog && <CancelBillDialog bill={dialog.cancel} onClose={close} />}
      {typeof dialog === 'object' && dialog && 'history' in dialog && <HistoryDialog bill={dialog.history} onClose={close} />}
    </div>
  )
}

function Overdue({ pay }: { pay: (target: PayTarget) => void }) {
  const { branchId } = useBranch()
  const defaults = useDefaults()
  const query = useQuery<{ items: OverdueRow[] }>({ queryKey: [`/api/bimbel/bills/overdue${branchParam(branchId)}`] })
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const items = query.data?.items ?? []
  if (items.length === 0) return <EmptyState icon={ReceiptText} title="Tidak ada tunggakan" description="Semua tagihan bulan-bulan sebelumnya sudah lunas." />
  return (
    <ul className="divide-y rounded-lg border">
      {items.map(row => (
        <li key={row.studentId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="font-medium">{row.studentName} <span className="text-xs font-normal text-muted-foreground">{row.branchName}</span></div>
            <div className="text-sm text-muted-foreground">{row.months.length} bulan sejak {MONTH_NAMES[row.oldest.month]} {row.oldest.year}</div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right font-semibold tabular-nums">{rupiah(row.totalLeft)}</div>
            <Button size="sm" variant="outline" onClick={() => window.open(waLink(row.parentPhone, reminderMessage(defaults?.businessName ?? '', row.studentName, row.months)), '_blank', 'noopener')}><BellRing />Ingatkan</Button>
            <Button size="sm" onClick={() => pay({ studentId: row.studentId, studentName: row.studentName, parentName: row.parentName })}><Banknote />Bayar</Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** SPP: the month's bills, overdue students, and (central admin) the tariffs. */
export default function Spp() {
  const { me, pusat } = useBranch()
  const [params, setParams] = useSearchParams()
  const [paying, setPaying] = useState<PayTarget | null>(null)
  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={Banknote} title="Halaman ini bukan untuk Anda" description="SPP dan kas dikelola admin." />
  const tab = params.get('tab') ?? 'tagihan'
  return (
    <div className="space-y-6">
      <PageHeader title="SPP" description="Tagihan bulanan, pembayaran, dan kwitansi." />
      <Tabs value={tab} onValueChange={(value) => { const next = new URLSearchParams(params); next.set('tab', value); next.delete('page'); setParams(next) }}>
        <TabsList><TabsTrigger value="tagihan">Tagihan</TabsTrigger><TabsTrigger value="tunggakan">Tunggakan</TabsTrigger>{pusat && <TabsTrigger value="tarif">Tarif</TabsTrigger>}</TabsList>
      </Tabs>
      {tab === 'tunggakan' ? <Overdue pay={setPaying} /> : tab === 'tarif' && pusat ? <Tariffs /> : <Bills pay={setPaying} />}
      {paying && <PaySheet {...paying} onClose={() => setPaying(null)} />}
    </div>
  )
}
