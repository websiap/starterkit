/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarCheck, ReceiptText, Wallet } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState } from '@/ui/page'
import { ReportTable, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { AGES, ageing } from '../ageing'
import { ENROLLMENT_LABEL, rupiah, type ArrearsRow, type ProgramReport, type SessionReportRow, type StudentBalance } from '../contract'
import { monthLabel } from '../periods'
import { branchParam, useBranch } from './branch'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { Refill, SettleDebtDialog, refillLabel } from './Packages'

// The tab `Laporan` of `Tagihan` (SPEC 6.17).

const REPORTS = { program: 'Per program', umur: 'Umur piutang', saldo: 'Saldo siswa', sesi: 'Sisa sesi' }
type ReportName = keyof typeof REPORTS

/** The report in the address (`?laporan=`). */
export function useReport(): ReportName {
  const name = useSearchParams()[0].get('laporan') ?? ''
  return name in REPORTS ? name as ReportName : 'program'
}

export function ReportPicker() {
  const [params, setParams] = useSearchParams()
  const change = (value: string) => { const next = new URLSearchParams(params); next.set('laporan', value); setParams(next) }
  return (
    <Select value={useReport()} onValueChange={change}>
      <SelectTrigger className="w-44" aria-label="Laporan"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(REPORTS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
    </Select>
  )
}

/** `Nota kredit` is shown once there is one. */
const REPORT: ReportColumn[] = [{ id: 'billed', header: 'Ditagih' }, { id: 'credited', header: 'Nota kredit' }, { id: 'paid', header: 'Dibayar' }, { id: 'owed', header: 'Sisa' }]

function PerProgram({ month }: { month: string }) {
  const { branchId } = useBranch()
  const query = useQuery<ProgramReport>({ queryKey: [`/api/bimbel/reports/programs?bulan=${month}${branchParam(branchId, false)}`], enabled: !!month })
  if (!query.data) return <Skeleton className="h-40 w-full" />
  const items = query.data.items
  const sum = (rows: ProgramReport['items']) => {
    const add = (key: 'billed' | 'credited' | 'paid') => rows.reduce((total, row) => total + row[key], 0)
    return { billed: add('billed'), credited: add('credited'), paid: add('paid'), owed: add('billed') - add('credited') - add('paid') }
  }
  const rows: ReportRow[] = [...new Set(items.map(item => item.program))].map((program) => {
    const own = items.filter(item => item.program === program)
    return { id: program, label: program, kind: 'group', values: sum(own), children: own.map(item => ({ id: `${program}/${item.category}`, label: item.category, values: sum([item]) })) }
  })
  if (rows.length) rows.push({ id: 'total', label: 'Total', kind: 'total', values: sum(items) })
  return (
    <div className="space-y-2">
      <ReportTable columns={REPORT.filter(column => column.id !== 'credited' || items.some(item => item.credited))} rows={rows} format={rupiah} labelHeader="Program" empty={`Belum ada tagihan yang jatuh tempo ${monthLabel(month)}.`} />
      {rows.length > 0 && <p className="text-xs text-muted-foreground">Dibayar termasuk yang dibayar dari saldo.</p>}
    </div>
  )
}

type Row = { studentId: number; studentName: string; branchName: string; cells: ReactNode[]; /** Under the name; and what tells two rows of one student apart. */ detail?: string; id?: number }

/** One row per student (or per program of one), amounts on the right, a total below. An empty header is that of the buttons. */
function PerStudent({ headers, rows, totals, note }: { headers: string[]; rows: Row[]; totals: ReactNode[]; note: string }) {
  const { branchId } = useBranch()
  const cells = (values: ReactNode[]) => values.map((value, i) => <TableCell key={i} className={`text-right tabular-nums ${i === values.length - 1 ? 'font-medium' : ''}`}>{value}</TableCell>)
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border"><Table>
        <TableHeader><TableRow><TableHead className="sticky left-0 bg-background">Siswa</TableHead>{headers.map(header => <TableHead key={header} className="text-right whitespace-normal sm:whitespace-nowrap">{header || <span className="sr-only">Tindakan</span>}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map(row => (
          <TableRow key={row.id ?? row.studentId}>
            <TableCell className="sticky left-0 min-w-28 bg-background whitespace-normal"><Link className="font-medium hover:text-primary hover:underline" to={`/app/siswa/${row.studentId}`}>{row.studentName}</Link>{(row.detail || !branchId) && <div className="text-xs text-muted-foreground">{[row.detail, !branchId && row.branchName].filter(Boolean).join(' · ')}</div>}</TableCell>
            {cells(row.cells)}
          </TableRow>
        ))}</TableBody>
        <TableFooter><TableRow><TableCell className="sticky left-0 bg-muted">Total, {new Set(rows.map(row => row.studentId)).size} siswa</TableCell>{cells(totals)}</TableRow></TableFooter>
      </Table></div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  )
}

const money = (value: number) => value ? rupiah(value) : '—'
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

function Ageing() {
  const { branchId } = useBranch()
  const today = useDefaults()?.today
  const query = useQuery<{ items: ArrearsRow[] }>({ queryKey: [`/api/bimbel/invoices/overdue${branchParam(branchId)}`] })
  if (!query.data || !today) return <Skeleton className="h-40 w-full" />
  const rows = ageing(query.data.items, today)
  if (rows.length === 0) return <EmptyState icon={ReceiptText} title="Tidak ada tunggakan" description="Semua tagihan yang sudah jatuh tempo lunas." />
  return <PerStudent headers={[...AGES, 'Total']} rows={rows.map(row => ({ ...row, cells: [...row.amounts, row.total].map(money) }))}
    totals={[...AGES.map((_, i) => sum(rows.map(row => row.amounts[i]!))), sum(rows.map(row => row.total))].map(money)}
    note="Dihitung dari hari setelah jatuh tempo sampai hari ini. Totalnya sama dengan tab Tunggakan." />
}

function Balances() {
  const { branchId } = useBranch()
  const rows = useQuery<{ items: StudentBalance[] }>({ queryKey: [`/api/bimbel/reports/balances${branchParam(branchId)}`] }).data?.items
  if (!rows) return <Skeleton className="h-40 w-full" />
  if (rows.length === 0) return <EmptyState icon={Wallet} title="Belum ada saldo siswa" description="Saldo terisi dari kelebihan bayar, setoran, atau nota kredit." />
  return <PerStudent headers={['Terakhir berubah', 'Saldo']} rows={rows.map(row => ({ ...row, cells: [<span className="inline-block min-w-22 whitespace-normal">{fullDate(row.changedOn)}</span>, rupiah(row.balance)] }))}
    totals={[null, rupiah(sum(rows.map(row => row.balance)))]} note="Uang siswa yang dipegang bimbel. Siswa yang sudah keluar atau diarsipkan tetap dihitung." />
}

/** Sessions left and owed (SPEC 6.15). */
function Sessions() {
  const { branchId } = useBranch()
  const [open, setOpen] = useState<SessionReportRow | null>(null)
  const rows = useQuery<{ items: SessionReportRow[] }>({ queryKey: [`/api/bimbel/reports/sessions${branchParam(branchId)}`] }).data?.items
  if (!rows) return <Skeleton className="h-40 w-full" />
  const close = () => setOpen(null)
  const count = (value: number, tone = '') => value ? <span className={tone}>{value}</span> : '—'
  return <>
    {rows.length === 0 ? <EmptyState icon={CalendarCheck} title="Belum ada paket sesi" description="Siswa yang ikut program dengan paket sesi tampil di sini." />
      : <PerStudent headers={['Hutang', 'Sisa', 'Berlaku sampai', '']} rows={rows.map(row => ({ ...row, id: row.enrollmentId, detail: `${row.programName}, ${row.feeName}${row.status === 'aktif' ? '' : ` (${ENROLLMENT_LABEL[row.status].toLowerCase()})`}`,
        cells: [count(row.pack.debt, 'font-medium text-destructive'), count(row.pack.left, 'font-medium'), row.pack.until ? <span className="inline-block min-w-22 whitespace-normal">{fullDate(row.pack.until)}</span> : '—',
          <Button size="sm" variant="outline" onClick={() => setOpen(row)}>{row.pack.refill ? refillLabel(row.pack) : 'Selesaikan hutang'}</Button>] }))}
        totals={[count(sum(rows.map(row => row.pack.debt)), 'text-destructive'), count(sum(rows.map(row => row.pack.left))), null, null]}
        note="Hutang: siswa sudah hadir, sesinya belum tertutup paket. Paket berikutnya melunasi hutang dulu, dari yang paling lama. Sesi yang masa berlakunya habis tidak dihitung." />}
    {open && (open.pack.refill ? <Refill enrollmentId={open.enrollmentId} onClose={close} /> : <SettleDebtDialog enrollment={{ id: open.enrollmentId, programName: open.programName }} onClose={close} />)}
  </>
}

export function Reports({ month }: { month: string }) {
  const report = useReport()
  return report === 'umur' ? <Ageing /> : report === 'saldo' ? <Balances /> : report === 'sesi' ? <Sessions /> : <PerProgram month={month} />
}
