/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Banknote, BellRing, CalendarClock, FileText, ReceiptText } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { RowActions } from '@/ui/RowActions'
import { StatCard } from '@/ui/StatCard'
import { INVOICE_STATUS_LABEL, rupiah, type ArrearsRow, type Invoice, type InvoiceList, type InvoiceStatus, type ProgramReport } from '../contract'
import { monthLabel } from '../periods'
import { reminderMessage, waLink } from '../wa'
import { branchParam, useBranch } from './branch'
import { AutoBillingDialog, GenerateDialog, InvoiceBadge, InvoiceDrawer } from './InvoiceDialogs'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PaySheet, type PayTarget } from './PaySheet'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: (Object.keys(INVOICE_STATUS_LABEL) as InvoiceStatus[]).map(value => ({ value, label: INVOICE_STATUS_LABEL[value] })) }]
const FACET_IDS = ['status']
const EXTRA = ['cabang', 'bulan'] as const

type TabProps = { pay: (target: PayTarget) => void; view: (id: number) => void; month: string }

/** Opens WhatsApp with a reminder for these open invoices of one student. */
export function useRemind() {
  const businessName = useDefaults()?.businessName ?? ''
  return (student: { studentName: string; parentPhone: string }, invoices: Parameters<typeof reminderMessage>[2]) =>
    void window.open(waLink(student.parentPhone, reminderMessage(businessName, student.studentName, invoices)), '_blank', 'noopener')
}

/** `Buat tagihan` asks for a month; the list shows what is due in one. */
function MonthInput({ month }: { month: string }) {
  const [params, setParams] = useSearchParams()
  const change = (value: string) => { const next = new URLSearchParams(params); next.delete('page'); if (value) next.set('bulan', value); else next.delete('bulan'); setParams(next) }
  return <label className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Jatuh tempo</span><Input type="month" className="w-44" value={month} onChange={e => change(e.target.value)} /></label>
}

function List({ pay, view, month }: TabProps) {
  const { branchId } = useBranch()
  const today = useDefaults()?.today ?? ''
  const remind = useRemind()
  const table = useDataTable<Invoice>({ endpoint: '/api/bimbel/invoices', facets: FACET_IDS, defaultSort: 'name', extra: EXTRA })
  const totals = (table.data as InvoiceList | undefined)?.totals
  const stat = (key: 'billed' | 'paid' | 'owed') => totals && rupiah(totals[key])

  const columns: Column<Invoice>[] = [
    { id: 'name', header: 'Siswa', sortable: true, className: 'min-w-32', cell: v => <div><div className="font-medium">{v.studentName}</div>{!branchId && <div className="text-xs text-muted-foreground">{v.branchName}</div>}</div> },
    { id: 'lines', header: 'Isi tagihan', className: 'min-w-48', cell: v => <button type="button" className="text-left hover:text-primary hover:underline" onClick={() => view(v.id)}>{v.lines.map((line, i) => <span key={i} className="block">{line.description}</span>)}<span className="font-mono text-xs text-muted-foreground">{v.number}</span></button> },
    { id: 'due', header: 'Jatuh tempo', sortable: true, className: 'whitespace-nowrap', cell: v => v.owed > 0 && v.dueOn < today ? <span className="text-destructive">{fullDate(v.dueOn)}<span className="block text-xs">lewat jatuh tempo</span></span> : fullDate(v.dueOn) },
    { id: 'total', header: 'Total', sortable: true, cell: v => <span className="tabular-nums whitespace-nowrap">{rupiah(v.total)}</span> },
    { id: 'left', header: 'Sisa', cell: v => <span className="font-medium tabular-nums whitespace-nowrap">{v.owed ? rupiah(v.owed) : '—'}</span> },
    { id: 'status', header: 'Status', sortable: true, cell: v => <InvoiceBadge status={v.status} /> },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard className="col-span-2 sm:col-span-1" label="Ditagih" value={stat('billed')} loading={!totals} />
        <StatCard label="Dibayar" value={stat('paid')} loading={!totals} />
        <StatCard label="Belum dibayar" value={stat('owed')} loading={!totals} />
      </div>
      <DataTable table={table} columns={columns} facets={FACETS} rowKey={v => v.id} searchPlaceholder="Cari siswa atau nomor…" empty={month ? `Belum ada tagihan yang jatuh tempo ${monthLabel(month)}.` : undefined}
        actions={v => <RowActions label={`Aksi untuk tagihan ${v.studentName}`}
          actions={[
            { label: 'Bayar', icon: Banknote, onSelect: () => pay({ studentId: v.studentId, studentName: v.studentName, parentName: v.parentName, invoiceId: v.id }), hidden: v.owed === 0 },
            { label: 'Rincian', icon: FileText, onSelect: () => view(v.id) },
            { label: 'Ingatkan lewat WA', icon: BellRing, onSelect: () => remind(v, [v]), hidden: v.owed === 0 },
          ]} />} />
    </div>
  )
}

function Arrears({ pay, view }: TabProps) {
  const { branchId } = useBranch()
  const remind = useRemind()
  const query = useQuery<{ items: ArrearsRow[] }>({ queryKey: [`/api/bimbel/invoices/overdue${branchParam(branchId)}`] })
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const items = query.data?.items ?? []
  if (items.length === 0) return <EmptyState icon={ReceiptText} title="Tidak ada tunggakan" description="Semua tagihan yang sudah jatuh tempo lunas." />
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{items.length} siswa, total {rupiah(items.reduce((sum, row) => sum + row.owed, 0))}. Dihitung sejak sehari setelah jatuh tempo.</p>
      <ul className="divide-y rounded-lg border">
        {items.map(row => (
          <li key={row.studentId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <div className="font-medium">{row.studentName} <span className="text-xs font-normal text-muted-foreground">{row.branchName}</span></div>
              <ul className="text-sm text-muted-foreground">{row.invoices.map(invoice => <li key={invoice.id}><button type="button" className="text-left hover:text-primary hover:underline" onClick={() => view(invoice.id)}>{invoice.lines.map(line => line.description).join(', ')}</button></li>)}</ul>
              <div className="text-xs text-destructive">sejak {fullDate(row.oldestDue)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-right font-semibold tabular-nums">{rupiah(row.owed)}</div>
              <Button size="sm" variant="outline" onClick={() => remind(row, row.invoices)}><BellRing />Ingatkan</Button>
              <Button size="sm" onClick={() => pay({ studentId: row.studentId, studentName: row.studentName, parentName: row.parentName })}><Banknote />Bayar</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

const REPORT: ReportColumn[] = [{ id: 'billed', header: 'Ditagih' }, { id: 'paid', header: 'Dibayar' }, { id: 'owed', header: 'Sisa' }]

function Report({ month }: TabProps) {
  const { branchId } = useBranch()
  const query = useQuery<ProgramReport>({ queryKey: [`/api/bimbel/reports/programs?bulan=${month}${branchParam(branchId, false)}`], enabled: !!month })
  if (!query.data) return <Skeleton className="h-40 w-full" />
  const items = query.data.items
  const sum = (rows: ProgramReport['items']) => {
    const billed = rows.reduce((total, row) => total + row.billed, 0), paid = rows.reduce((total, row) => total + row.paid, 0)
    return { billed, paid, owed: billed - paid }
  }
  const rows: ReportRow[] = [...new Set(items.map(item => item.program))].map((program) => {
    const own = items.filter(item => item.program === program)
    return { id: program, label: program, kind: 'group', values: sum(own), children: own.map(item => ({ id: `${program}/${item.category}`, label: item.category, values: sum([item]) })) }
  })
  if (rows.length) rows.push({ id: 'total', label: 'Total', kind: 'total', values: sum(items) })
  return <ReportTable columns={REPORT} rows={rows} format={rupiah} labelHeader="Program" empty={`Belum ada tagihan yang jatuh tempo ${monthLabel(month)}.`} />
}

const TABS = { tagihan: List, tunggakan: Arrears, program: Report }

/** `Tagihan`: the invoices due in a month, overdue students, and the month per program. */
export default function Invoices() {
  const { me, pusat, branchId } = useBranch()
  const defaults = useDefaults()
  const [params, setParams] = useSearchParams()
  const [paying, setPaying] = useState<PayTarget | null>(null)
  const [dialog, setDialog] = useState<'generate' | 'auto' | null>(null)
  const drawer = useViewParam()
  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={Banknote} title="Halaman ini bukan untuk Anda" description="Tagihan dan kas dikelola admin." />
  const requested = params.get('tab') ?? ''
  const tab = requested in TABS ? requested as keyof typeof TABS : 'tagihan'
  const Tab = TABS[tab]
  const month = params.get('bulan') || defaults?.today.slice(0, 7) || ''
  const change = (value: string) => { const next = new URLSearchParams(params); next.set('tab', value); for (const key of ['page', 'view']) next.delete(key); setParams(next) }
  return (
    <div className="space-y-6">
      <PageHeader title="Tagihan" description="Tagihan siswa, pembayaran, dan kwitansi."
        actions={<>
          {pusat && <Button variant="outline" onClick={() => setDialog('auto')}><CalendarClock />Tagihan otomatis</Button>}
          <Button variant="outline" onClick={() => setDialog('generate')}><ReceiptText />Buat tagihan</Button>
        </>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={change}><TabsList><TabsTrigger value="tagihan">Tagihan</TabsTrigger><TabsTrigger value="tunggakan">Tunggakan</TabsTrigger><TabsTrigger value="program">Per program</TabsTrigger></TabsList></Tabs>
        {tab !== 'tunggakan' && <MonthInput month={month} />}
      </div>
      <Tab pay={setPaying} view={drawer.open} month={month} />
      <InvoiceDrawer id={drawer.id} onClose={drawer.close} onPay={setPaying} />
      {paying && <PaySheet {...paying} onClose={() => setPaying(null)} />}
      {dialog === 'generate' && <GenerateDialog branchId={branchId} month={month} onClose={() => setDialog(null)} />}
      {dialog === 'auto' && <AutoBillingDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
