/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { BarChart3, Printer } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { CopyTsv } from '@/ui/CopyTsv'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { isStaff, MONTH_NAMES, SCHOOL_MONTHS, type AcademicYear, type Arrears, type CashRow, type DailyCash, type SavingsBalanceRow, type SavingsBalances, type SchoolClass, STUDENT_STATUS_LABEL } from '../contract'
import { Money } from './labels'
import { useMe } from './me'
import { longDate } from './ReceiptPage'
import { ClickableRows, ROW_LINK } from './rows'
import { StudentDrawer } from './StudentDrawer'

const PRINT_A4 = `@media print{@page{size:A4 portrait;margin:12mm}body *{visibility:hidden}#print,#print *{visibility:visible}#print{position:absolute;left:0;top:0;width:100%}#print .no-print{display:none}}`
const ANY = 'any'

/** The printable part of a report, with a heading that only shows on paper. */
function Printable({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div id="print" className="space-y-4">
      <style>{PRINT_A4}</style>
      <div className="hidden print:block"><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm">{subtitle}</p></div>
      {children}
    </div>
  )
}

const Num = ({ children, className = '' }: { children: ReactNode; className?: string }) => <TableCell className={`text-right tabular-nums ${className}`}>{children}</TableCell>

const net = (rows: CashRow[], kind: CashRow['kind']) => rows.filter(r => r.kind === kind).reduce((sum, r) => sum + r.in - r.out, 0)

/**
 * The day's answer in one line per staff member: cash in hand to hand over (cash received less cash paid out), and
 * transfers, which are already in the school's account. The table below gives the detail.
 */
function Handover({ rows, admin }: { rows: CashRow[]; admin: boolean }) {
  const people = [...Map.groupBy(rows, r => r.cashier)].map(([cashier, own]) => ({ cashier, cash: net(own, 'cash'), transfer: net(own, 'transfer') }))
  const cash = net(rows, 'cash')
  const transfer = net(rows, 'transfer')
  return (
    <Card className="gap-3 p-4">
      <div>
        <p className="text-sm text-muted-foreground">{admin ? 'Uang tunai yang harus disetor' : 'Uang tunai yang harus Anda setor'}</p>
        <p className="text-2xl font-semibold tabular-nums"><Money value={Math.max(cash, 0)} /></p>
        {cash < 0 && <p className="text-sm text-amber-700 dark:text-amber-400">Uang tunai yang keluar <Money value={-cash} /> lebih banyak dari yang diterima.</p>}
        {transfer !== 0 && <p className="text-sm text-muted-foreground">Transfer <Money value={transfer} /> sudah masuk rekening sekolah, tidak perlu disetor.</p>}
      </div>
      {admin && people.length > 1 && (
        <ul className="divide-y border-t text-sm">
          {people.map(p => (
            <li key={p.cashier} className="flex flex-wrap justify-between gap-x-4 py-2">
              <span className="font-medium">{p.cashier}</span>
              <span className="tabular-nums">tunai <Money value={p.cash} />{p.transfer !== 0 && <span className="text-muted-foreground"> · transfer <Money value={p.transfer} /></span>}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function DailyCashTab({ admin, today }: { admin: boolean; today: string }) {
  const [params, setParams] = useSearchParams()
  const date = params.get('tanggal') || today
  const query = useQuery<DailyCash>({ queryKey: [`/api/schoolpay/reports/daily-cash?tanggal=${date}`] })
  const data = query.data
  const tsv = () => [['Petugas', 'Metode', 'Sumber', 'Transaksi', 'Masuk', 'Keluar', 'Bersih'], ...(data?.rows ?? []).map(r => [r.cashier, r.method, r.source === 'pembayaran' ? 'Pembayaran' : 'Tabungan', r.count, r.in, r.out, r.in - r.out])]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Input type="date" className="w-44" aria-label="Tanggal" value={date} max={today} onChange={(event) => setParams(current => { const next = new URLSearchParams(current); next.set('tanggal', event.target.value); return next }, { replace: true })} />
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => window.print()}><Printer />Cetak</Button>
      </div>
      <p className="text-sm text-muted-foreground">{admin ? 'Uang yang diterima dan dikeluarkan tiap petugas per metode.' : 'Uang yang Anda terima dan keluarkan per metode.'} Pembayaran dari tabungan dan pemindahan lebih bayar tidak dihitung karena tidak ada uang yang berpindah.</p>
      {query.isLoading ? <Skeleton className="h-40 w-full" /> : !data || data.rows.length === 0 ? <EmptyState title="Tidak ada transaksi" description={`Belum ada uang masuk atau keluar pada ${longDate(date)}.`} /> : (
        <Printable title="Rekap kas harian" subtitle={longDate(date)}>
          <Handover rows={data.rows} admin={admin} />
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="hidden pl-4 sm:table-cell">Petugas</TableHead><TableHead className="pl-4 sm:pl-2">Metode</TableHead><TableHead className="hidden sm:table-cell">Sumber</TableHead><TableHead className="hidden text-right sm:table-cell">Transaksi</TableHead><TableHead className="hidden text-right sm:table-cell">Masuk</TableHead><TableHead className="hidden text-right sm:table-cell">Keluar</TableHead><TableHead className="pr-4 text-right">Bersih</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.rows.map((r, index) => (
                  <TableRow key={index}>
                    <TableCell className="hidden pl-4 sm:table-cell">{r.cashier}</TableCell>
                    <TableCell className="whitespace-normal pl-4 sm:pl-2">{r.method}<div className="text-xs text-muted-foreground sm:hidden">{r.cashier} · {r.source === 'pembayaran' ? 'Pembayaran' : 'Tabungan'} · {r.count}×</div>{r.out > 0 && <div className="text-xs text-muted-foreground sm:hidden">masuk <Money value={r.in} /> · keluar <Money value={r.out} /></div>}</TableCell>
                    <TableCell className="hidden sm:table-cell">{r.source === 'pembayaran' ? 'Pembayaran' : 'Tabungan'}</TableCell>
                    <Num className="hidden sm:table-cell">{r.count}</Num>
                    <Num className="hidden sm:table-cell"><Money value={r.in} /></Num><Num className="hidden sm:table-cell"><Money value={r.out} /></Num><Num className="pr-4 font-medium"><Money value={r.in - r.out} /></Num>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter><TableRow><TableCell className="hidden sm:table-cell" /><TableCell className="pl-4 font-semibold sm:pl-2">Total</TableCell><TableCell className="hidden sm:table-cell" colSpan={2} /><Num className="hidden sm:table-cell"><Money value={data.in} /></Num><Num className="hidden sm:table-cell"><Money value={data.out} /></Num><Num className="pr-4 font-semibold"><Money value={data.in - data.out} /></Num></TableRow></TableFooter>
            </Table>
          </Card>
          <p className="hidden pt-10 text-sm print:grid print:grid-cols-2"><span>Diserahkan oleh</span><span>Diterima oleh</span></p>
        </Printable>
      )}
    </div>
  )
}

function ArrearsTab({ today }: { today: string }) {
  const [params, setParams] = useSearchParams()
  const view = useViewParam()
  const set = (key: string, value: string) => setParams(current => { const next = new URLSearchParams(current); if (value) next.set(key, value); else next.delete(key); return next }, { replace: true })
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'] })
  const yearId = params.get('tahun') || String(years.data?.items.find(year => year.active)?.id ?? '')
  const classes = useQuery<{ items: SchoolClass[] }>({ queryKey: [`/api/schoolpay/classes?tahun=${yearId}`], enabled: yearId !== '' })
  const search = new URLSearchParams({ ...(yearId ? { tahun: yearId } : {}), ...(params.get('bulan') ? { bulan: params.get('bulan')! } : {}), ...(params.get('kelas') ? { kelas: params.get('kelas')! } : {}) })
  const query = useQuery<Arrears>({ queryKey: [`/api/schoolpay/reports/arrears?${search}`], enabled: years.isSuccess })
  const data = query.data
  const tsv = () => [['NIS', 'Nama', 'Kelas', 'Rincian', 'Tunggakan'], ...(data?.students ?? []).map(s => [s.nis, s.name, s.className ?? '', s.detail, s.amount])]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Select value={yearId} onValueChange={(value) => set('tahun', value)}>
          <SelectTrigger className="w-40" aria-label="Tahun ajaran"><SelectValue placeholder="Tahun ajaran" /></SelectTrigger>
          <SelectContent>{years.data?.items.map(year => <SelectItem key={year.id} value={String(year.id)}>{year.name}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={String(data?.month ?? '')} onValueChange={(value) => set('bulan', value)}>
          <SelectTrigger className="w-44" aria-label="Sampai bulan"><SelectValue placeholder="Sampai bulan" /></SelectTrigger>
          <SelectContent>{SCHOOL_MONTHS.map(m => <SelectItem key={m} value={String(m)}>s.d. {MONTH_NAMES[m]}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={params.get('kelas') || ANY} onValueChange={(value) => set('kelas', value === ANY ? '' : value)}>
          <SelectTrigger className="w-40" aria-label="Kelas"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua kelas</SelectItem>{classes.data?.items.map(k => <SelectItem key={k.id} value={String(k.id)}>{k.name}</SelectItem>)}<SelectItem value="none">Tanpa kelas</SelectItem></SelectContent>
        </Select>
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => window.print()}><Printer />Cetak</Button>
      </div>
      {data && data.uninvoiced > 0 && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 print:hidden dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <strong>{data.uninvoiced} siswa aktif belum ditagih</strong> di {data.yearName} untuk satu jenis pembayaran atau lebih, jadi tidak masuk hitungan tunggakan.{' '}
          <Link className="font-medium underline underline-offset-4" to={`/app/siswa?tahun=${data.yearId}&tagihan=belum`}>Lihat siswanya</Link>
        </p>
      )}
      {query.isLoading || !data ? <Skeleton className="h-40 w-full" /> : data.students.length === 0 ? <EmptyState title="Tidak ada tunggakan" description={`Semua tagihan sampai ${data.monthLabel} sudah lunas.`} /> : (
        <Printable title={`Tunggakan ${data.yearName}`} subtitle={`Sampai ${data.monthLabel}, termasuk tagihan sekali bayar.`}>
          <p className="text-sm text-muted-foreground">Sampai {data.monthLabel}: <Money value={data.amount} className="text-base font-semibold text-foreground" /> dari {data.students.length} siswa. Tagihan sekali bayar selalu dihitung.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {data.classes.map(k => <div key={k.classId ?? 0} className="rounded-md border p-3"><p className="text-sm text-muted-foreground">{k.className} · {k.students} siswa</p><p className="font-semibold"><Money value={k.amount} /></p></div>)}
          </div>
          <ClickableRows><Card className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4">Siswa</TableHead><TableHead className="hidden sm:table-cell">Kelas</TableHead><TableHead className="hidden md:table-cell">Rincian</TableHead><TableHead className="pr-4 text-right">Tunggakan</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.students.map(s => (
                  <TableRow key={s.studentId}>
                    <TableCell className="pl-4"><button type="button" data-row-link className={`${ROW_LINK} text-left`} onClick={() => view.open(s.studentId)}>{s.name}</button><div className="text-xs text-muted-foreground">{s.nis}<span className="sm:hidden"> · {s.className ?? 'tanpa kelas'}</span></div><div className="whitespace-normal text-xs text-muted-foreground md:hidden">{s.detail}</div></TableCell>
                    <TableCell className="hidden sm:table-cell">{s.className ?? '–'}</TableCell>
                    <TableCell className="hidden whitespace-normal text-sm md:table-cell">{s.detail}</TableCell>
                    <Num className="pr-4"><Money value={s.amount} /></Num>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card></ClickableRows>
        </Printable>
      )}
      <StudentDrawer view={view} rows={(data?.students ?? []).map(s => ({ id: s.studentId }))} today={today} />
    </div>
  )
}

/** A balance's class in the active year, or for a graduate, a leaver or an archived student their status and last class. */
const placeOf = (s: SavingsBalanceRow) => s.group === 'kelas' ? s.className!
  : s.group === 'tanpa' ? 'Tanpa kelas'
  : [s.group === 'arsip' ? `Diarsipkan (${STUDENT_STATUS_LABEL[s.status].toLowerCase()})` : STUDENT_STATUS_LABEL[s.status], s.lastClass].filter(Boolean).join(' · ')

function SavingsTab({ today }: { today: string }) {
  const view = useViewParam()
  const query = useQuery<SavingsBalances>({ queryKey: ['/api/schoolpay/reports/savings'] })
  const data = query.data
  const tsv = () => [['NIS', 'Nama', 'Kelas', 'Saldo'], ...(data?.students ?? []).map(s => [s.nis, s.name, placeOf(s), s.balance])]
  if (query.isLoading || !data) return <Skeleton className="h-40 w-full" />
  const waiting = data.classes.filter(k => k.group === 'lulus' || k.group === 'keluar')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground">Saldo semua tabungan: <Money value={data.balance} className="text-base font-semibold text-foreground" /></p>
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => window.print()}><Printer />Cetak</Button>
      </div>
      {data.students.length === 0 ? <EmptyState title="Belum ada saldo tabungan" /> : (
        <Printable title="Saldo tabungan" subtitle={`Kelas tahun ajaran aktif. Total ${data.balance.toLocaleString('id-ID')}.`}>
          {waiting.length > 0 && <p className="text-sm text-muted-foreground print:hidden">
            {waiting.map(k => `${k.students} siswa ${k.group === 'lulus' ? 'lulus' : 'keluar'}`).join(' dan ')} belum mengambil saldo <Money value={waiting.reduce((sum, k) => sum + k.balance, 0)} className="font-medium text-foreground" />. Buka siswanya untuk mencatat penarikan.
          </p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {data.classes.map(k => <div key={k.key} className={`rounded-md border p-3${k.group === 'lulus' || k.group === 'keluar' ? ' border-amber-300 dark:border-amber-800' : ''}`}><p className="text-sm text-muted-foreground">{k.className} · {k.students} siswa</p><p className="font-semibold"><Money value={k.balance} /></p></div>)}
          </div>
          <ClickableRows><Card className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4">Siswa</TableHead><TableHead className="hidden sm:table-cell">Kelas</TableHead><TableHead className="pr-4 text-right">Saldo</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.students.map(s => (
                  <TableRow key={s.studentId}>
                    <TableCell className="pl-4"><button type="button" data-row-link className={`${ROW_LINK} text-left`} onClick={() => view.open(s.studentId)}>{s.name}</button><div className="text-xs text-muted-foreground">{s.nis}<span className="sm:hidden"> · {placeOf(s)}</span></div></TableCell>
                    <TableCell className="hidden whitespace-normal sm:table-cell">{placeOf(s)}</TableCell>
                    <Num className="pr-4"><Money value={s.balance} /></Num>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card></ClickableRows>
        </Printable>
      )}
      <StudentDrawer view={view} rows={data.students.map(s => ({ id: s.studentId }))} today={today} ledger />
    </div>
  )
}

/** Laporan (SPEC 10): daily cash, arrears and savings balances; transactions have their own page. */
export default function Reports() {
  const { me, loading } = useMe()
  const [params, setParams] = useSearchParams()
  if (loading || !me) return <Skeleton className="h-40 w-full" />
  if (!isStaff(me.role)) return <EmptyState icon={BarChart3} title="Hanya untuk petugas" />
  const tab = params.get('tab') ?? 'setoran'
  return (
    <div className="space-y-6">
      <PageHeader title="Laporan" description={<>Rekap kas harian, tunggakan, dan saldo tabungan. Daftar semua transaksi ada di <Link className="underline" to="/app/transaksi">Transaksi</Link>.</>} />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value }, { replace: true })}>
        <TabsList><TabsTrigger value="setoran">Rekap kas harian</TabsTrigger><TabsTrigger value="tunggakan">Tunggakan</TabsTrigger><TabsTrigger value="tabungan">Tabungan</TabsTrigger></TabsList>
        <TabsContent value="setoran" className="pt-4"><DailyCashTab admin={me.role === 'bendahara'} today={me.today} /></TabsContent>
        <TabsContent value="tunggakan" className="pt-4"><ArrearsTab today={me.today} /></TabsContent>
        <TabsContent value="tabungan" className="pt-4"><SavingsTab today={me.today} /></TabsContent>
      </Tabs>
    </div>
  )
}
