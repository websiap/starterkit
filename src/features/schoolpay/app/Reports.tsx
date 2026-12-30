/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams, type NavigateOptions } from 'react-router-dom'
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
import { isStaff, MONTH_NAMES, SCHOOL_MONTHS, type AcademicYear, type Arrears, type CashRow, type DailyCash, type Me, type SavingsBalances, type SchoolClass } from '../contract'
import { Money } from './labels'
import { useMe } from './me'
import { usePrint } from './print'
import { longDate } from './ReceiptPage'
import { ArrearsPaper, DailyCashPaper, placeOf, SavingsPaper } from './ReportPapers'
import { ClickableRows, ROW_LINK } from './rows'
import { StudentDrawer } from './StudentDrawer'

const ANY = 'any'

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

function DailyCashTab({ me }: { me: Me }) {
  const admin = me.role === 'bendahara'
  const today = me.today
  const { printing, print } = usePrint<true>()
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
        <Button variant="outline" size="sm" disabled={!data} onClick={() => print(true)}><Printer />Cetak</Button>
      </div>
      <p className="text-sm text-muted-foreground">{admin ? 'Uang yang diterima dan dikeluarkan tiap petugas per metode.' : 'Uang yang Anda terima dan keluarkan per metode.'} Pembayaran dari tabungan dan pemindahan lebih bayar tidak dihitung karena tidak ada uang yang berpindah.</p>
      {query.isLoading ? <Skeleton className="h-40 w-full" /> : !data || data.rows.length === 0 ? <EmptyState title="Tidak ada transaksi" description={`Belum ada uang masuk atau keluar pada ${longDate(date)}.`} /> : (
        <div className="space-y-4">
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
        </div>
      )}
      {printing && data && <DailyCashPaper data={data} me={me} />}
    </div>
  )
}

function ArrearsTab({ me }: { me: Me }) {
  const today = me.today
  const { printing, print } = usePrint<true>()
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
        <Button variant="outline" size="sm" disabled={!data} onClick={() => print(true)}><Printer />Cetak</Button>
      </div>
      {data && data.uninvoiced > 0 && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 print:hidden dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <strong>{data.uninvoiced} siswa aktif belum ditagih</strong> di {data.yearName} untuk satu jenis pembayaran atau lebih, jadi tidak masuk hitungan tunggakan.{' '}
          <Link className="font-medium underline underline-offset-4" to={`/app/siswa?tahun=${data.yearId}&tagihan=belum`}>Lihat siswanya</Link>
        </p>
      )}
      {query.isLoading || !data ? <Skeleton className="h-40 w-full" /> : data.students.length === 0 ? <EmptyState title="Tidak ada tunggakan" description={`Semua tagihan sampai ${data.monthLabel} sudah lunas.`} /> : (
        <div className="space-y-4">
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
        </div>
      )}
      <StudentDrawer view={view} rows={(data?.students ?? []).map(s => ({ id: s.studentId }))} today={today} />
      {printing && data && <ArrearsPaper data={data} me={me} className={params.get('kelas') === 'none' ? 'tanpa kelas' : classes.data?.items.find(k => String(k.id) === params.get('kelas'))?.name ?? null} />}
    </div>
  )
}

/**
 * Balances narrowed to a group (a class, graduates or leavers who have not taken theirs, ...) and a name or NIS; the
 * groups' counts and totals are of what is left, so the screen, the copy and the print agree.
 */
const filterSavings = (data: SavingsBalances, groupKey: string, text: string): SavingsBalances => {
  const words = text.trim().toLowerCase()
  const students = data.students.filter(s => (!groupKey || s.groupKey === groupKey) && (!words || s.name.toLowerCase().includes(words) || s.nis.toLowerCase().includes(words)))
  const classes = data.classes.flatMap(k => {
    const own = students.filter(s => s.groupKey === k.key)
    return own.length ? [{ ...k, students: own.length, balance: own.reduce((sum, s) => sum + s.balance, 0) }] : []
  })
  return { classes, students, balance: students.reduce((sum, s) => sum + s.balance, 0) }
}

/**
 * The search parameters, and a way to change them that keeps a change still on its way. An address change waits for the
 * session check (the area's loader) and a newer one replaces it, while `setSearchParams` starts from the address on
 * screen: a filter picked meanwhile would undo the search, or the search the filter. So each change starts from the
 * last one asked for.
 */
function useAddress() {
  const [params, setParams] = useSearchParams()
  const { key } = useLocation()
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params, key])
  const change = (patch: Record<string, string>, options?: NavigateOptions) => {
    const next = new URLSearchParams(latest.current)
    for (const [name, value] of Object.entries(patch)) if (value) next.set(name, value); else next.delete(name)
    latest.current = next
    setParams(next, options)
  }
  return { params, change }
}

/**
 * Keeps its own text and writes it, trimmed, to the address after a pause in typing (as the starter's `SearchBox` in
 * DataTable.tsx, which is not exported); an emptied box is written at once. `value` coming back as we sent it is our own
 * echo and is ignored; another `value` (Back, a link) replaces the text.
 */
function SearchBox({ value, onSearch }: { value: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(value)
  const sent = useRef(value)
  const search = useRef(onSearch)
  useEffect(() => { search.current = onSearch })
  useEffect(() => {
    if (value === sent.current) return
    sent.current = value
    setText(value)
  }, [value])
  useEffect(() => {
    const next = text.trim()
    if (next === sent.current) return
    const send = () => { sent.current = next; search.current(next) }
    if (!next) return send()
    const timer = setTimeout(send, 300)
    return () => clearTimeout(timer)
  }, [text])
  return <Input className="h-9 w-52" type="search" placeholder="Cari nama atau NIS…" aria-label="Cari siswa" value={text} onChange={event => setText(event.target.value)} />
}

function SavingsTab({ me }: { me: Me }) {
  const today = me.today
  const { printing, print } = usePrint<true>()
  const { params, change } = useAddress()
  const view = { id: params.get('view'), open: (id: string | number) => change({ view: String(id) }), close: () => change({ view: '' }) }
  const set = (key: string, value: string) => change({ [key]: value }, { replace: true })
  // A new box per reset: it also drops text that has not reached the address yet.
  const [resets, setResets] = useState(0)
  const reset = () => { setResets(count => count + 1); change({ kelompok: '', cari: '', view: '' }, { replace: true }) }
  const query = useQuery<SavingsBalances>({ queryKey: ['/api/schoolpay/reports/savings'] })
  const all = query.data
  const groupKey = params.get('kelompok') ?? ''
  const text = params.get('cari') ?? ''
  if (query.isLoading || !all) return <Skeleton className="h-40 w-full" />
  const group = all.classes.find(k => k.key === groupKey)
  const data = filterSavings(all, group ? groupKey : '', text)
  const filtered = Boolean(group || text.trim())
  const label = [group && (group.group === 'kelas' ? `Kelas ${group.className}` : group.className), text.trim() && `pencarian "${text.trim()}"`].filter(Boolean).join(' · ')
  const tsv = () => [['NIS', 'Nama', 'Kelas', 'Saldo'], ...data.students.map(s => [s.nis, s.name, placeOf(s), s.balance])]
  const waiting = all.classes.filter(k => k.group === 'lulus' || k.group === 'keluar')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Select value={group ? groupKey : ANY} onValueChange={(value) => set('kelompok', value === ANY ? '' : value)}>
          <SelectTrigger className="w-56" aria-label="Kelompok"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua kelompok</SelectItem>{all.classes.map(k => <SelectItem key={k.key} value={k.key}>{k.group === 'kelas' ? `Kelas ${k.className}` : k.className}</SelectItem>)}</SelectContent>
        </Select>
        <SearchBox key={resets} value={text} onSearch={next => set('cari', next)} />
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" disabled={data.students.length === 0} onClick={() => print(true)}><Printer />Cetak</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {filtered
          ? <>{label}: <Money value={data.balance} className="text-base font-semibold text-foreground" /> dari {data.students.length} siswa · saldo semua tabungan <Money value={all.balance} /> · <button type="button" className="underline underline-offset-4" onClick={reset}>Hapus filter</button></>
          : <>Saldo semua tabungan: <Money value={all.balance} className="text-base font-semibold text-foreground" /> dari {all.students.length} siswa</>}
      </p>
      {all.students.length === 0 ? <EmptyState title="Belum ada saldo tabungan" /> : (
        <div className="space-y-4">
          {waiting.length > 0 && !filtered && <p className="text-sm text-muted-foreground">
            {waiting.map(k => `${k.students} siswa ${k.group === 'lulus' ? 'lulus' : 'keluar'}`).join(' dan ')} belum mengambil saldo <Money value={waiting.reduce((sum, k) => sum + k.balance, 0)} className="font-medium text-foreground" />. Pilih kelompoknya di atas, lalu buka siswanya untuk mencatat penarikan.
          </p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {all.classes.map(k => {
              const chosen = k.key === groupKey
              return (
                <button key={k.key} type="button" aria-pressed={chosen} onClick={() => set('kelompok', chosen ? '' : k.key)}
                  className={`rounded-md border p-3 text-left transition-colors hover:bg-muted/50${k.group === 'lulus' || k.group === 'keluar' ? ' border-amber-300 dark:border-amber-800' : ''}${chosen ? ' ring-2 ring-primary' : ''}`}>
                  <p className="text-sm text-muted-foreground">{k.className} · {k.students} siswa</p><p className="font-semibold"><Money value={k.balance} /></p>
                </button>
              )
            })}
          </div>
          {data.students.length === 0 ? <EmptyState title="Tidak ada siswa yang cocok" description="Ubah kelompok atau kata pencarian." /> : (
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
          )}
        </div>
      )}
      <StudentDrawer view={view} rows={data.students.map(s => ({ id: s.studentId }))} today={today} ledger />
      {printing && <SavingsPaper data={data} me={me} filter={filtered ? label : undefined} />}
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
        <TabsContent value="setoran" className="pt-4"><DailyCashTab me={me} /></TabsContent>
        <TabsContent value="tunggakan" className="pt-4"><ArrearsTab me={me} /></TabsContent>
        <TabsContent value="tabungan" className="pt-4"><SavingsTab me={me} /></TabsContent>
      </Tabs>
    </div>
  )
}
