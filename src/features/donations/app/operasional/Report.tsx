/** @jsxImportSource react */
// The campaign/global report (PLAN phase 7, the prototype's "Laporan" screen): submissions, paid principal per
// currency, closing rate, the labelled paid average, paid per day, time to pay, payment methods, devices and the
// per-campaign/per-CS tables. Every metric is derived from recorded donations (imported history included); a CS
// sees only the donations assigned to them, so the CS filter and the per-CS table exist for administrators only.
// The fundraiser filter's slot is prepared for phase 6: the API accepts a referral code, the dropdown waits for the
// enrollment list that would fill it. The export button writes the same filtered rows to XLSX in the browser.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import type { ReportBucket, ReportSection, ReportView } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'
import { exportReport } from '@/features/donations/report-export'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { request } from '@/ui/shared'

const dayFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** "25 Okt 2026" for a `YYYY-MM-DD` day, as the rest of the app writes dates. */
const showDay = (day: string | undefined) => day ? dayFormat.format(new Date(`${day}T00:00:00Z`)) : ''

const DAY = 86_400_000
const wibToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
const shiftDay = (day: string, delta: number) => new Date(Date.parse(`${day}T00:00:00Z`) + delta * DAY).toISOString().slice(0, 10)
const monthStart = () => `${wibToday().slice(0, 7)}-01`
const yearStart = () => `${wibToday().slice(0, 4)}-01-01`

const PERIODS = [
  { key: '30', label: '30 hari terakhir' },
  { key: '7', label: '7 hari terakhir' },
  { key: 'bulan', label: 'Bulan ini' },
  { key: 'tahun', label: 'Tahun ini' },
  { key: 'kustom', label: 'Rentang tanggal' },
] as const

const money = (value: string, currency: ReportSection['currency']) => displayAmount(BigInt(value), currency)
const percent = (fraction: number) => `${(fraction * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
const count = (value: number) => value.toLocaleString('id-ID')

function Bars({ rows, format }: { rows: ReportBucket[]; format?: (row: ReportBucket) => string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Belum ada data pada periode ini.</p>
  const max = Math.max(...rows.map(row => row.count), 1)
  return <div className="space-y-2.5">
    {rows.map(row => <div key={row.label} className="space-y-1">
      <div className="flex justify-between gap-3 text-sm">
        <span>{row.label}</span>
        <span className="tabular-nums text-muted-foreground">{format ? format(row) : count(row.count)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${row.count / max * 100}%` }} />
      </div>
    </div>)}
  </div>
}

function DailyChart({ section }: { section: ReportSection }) {
  if (!section.daily.length) return <p className="text-sm text-muted-foreground">Belum ada data pada periode ini.</p>
  const max = Math.max(...section.daily.map(day => Number(day.principal)), 1)
  return <>
    <div className="flex h-40 items-end gap-0.5">
      {section.daily.map(day => <div key={day.day} className="flex-1 rounded-t bg-primary/80 hover:bg-primary"
        style={{ height: `${Math.max(2, Number(day.principal) / max * 100)}%` }}
        title={`${showDay(day.day)}: ${money(day.principal, section.currency)} · ${count(day.count)} donasi lunas`} />)}
    </div>
    <div className="mt-2 flex justify-between text-xs text-muted-foreground">
      <span>{showDay(section.daily[0]?.day)}</span><span>{showDay(section.daily.at(-1)?.day)}</span>
    </div>
  </>
}

export default function Report({ campaignId }: { campaignId?: number }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('30')
  const [fromDay, setFromDay] = useState(shiftDay(wibToday(), -29))
  const [toDay, setToDay] = useState(wibToday())
  const [status, setStatus] = useState<'all' | 'paid'>('all')
  const [cs, setCs] = useState('all')
  const [campaign, setCampaign] = useState(campaignId ? String(campaignId) : 'all')
  const [currencyTab, setCurrencyTab] = useState<string>('')
  const [exporting, setExporting] = useState(false)

  const window = useMemo(() => {
    const today = wibToday()
    if (period === '7') return { from: shiftDay(today, -6), to: today }
    if (period === 'bulan') return { from: monthStart(), to: today }
    if (period === 'tahun') return { from: yearStart(), to: today }
    if (period === '30') return { from: shiftDay(today, -29), to: today }
    return { from: fromDay, to: toDay }
  }, [period, fromDay, toDay])

  const params = new URLSearchParams({ from: window.from, to: window.to, status })
  // Inside a campaign's workspace the report is that campaign's; elsewhere the picker chooses one or all.
  if (campaign !== 'all') params.set('kampanye', campaign)
  if (cs !== 'all') params.set('cs', cs)
  const key = `/api/operasional/laporan?${params.toString()}`
  const { data, error, isLoading } = useQuery<ReportView>({ queryKey: [key] })

  const sections = data?.sections ?? []
  const section = sections.find(item => item.currency === currencyTab) ?? sections[0]

  return <div className="space-y-6">
    <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-end">
      <div className="grid gap-1.5">
        <Label htmlFor="report-period" className="text-xs text-muted-foreground">Periode</Label>
        <Select value={period} onValueChange={value => setPeriod(value as typeof period)}>
          <SelectTrigger id="report-period" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODS.map(item => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {period === 'kustom' && <>
        <div className="grid gap-1.5">
          <Label htmlFor="report-from" className="text-xs text-muted-foreground">Dari</Label>
          <Input id="report-from" type="date" className="w-full sm:w-40" value={fromDay} max={toDay} onChange={event => setFromDay(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="report-to" className="text-xs text-muted-foreground">Sampai</Label>
          <Input id="report-to" type="date" className="w-full sm:w-40" value={toDay} min={fromDay} onChange={event => setToDay(event.target.value)} />
        </div>
      </>}
      {!campaignId && <div className="grid gap-1.5">
        <Label htmlFor="report-campaign" className="text-xs text-muted-foreground">Kampanye</Label>
        <Select value={campaign} onValueChange={setCampaign}>
          <SelectTrigger id="report-campaign" className="w-full sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua kampanye</SelectItem>
            {(data?.campaigns ?? []).map(item => <SelectItem key={item.id} value={String(item.id)}>{item.title}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>}
      {(data?.staff.length ?? 0) > 0 && <div className="grid gap-1.5">
        <Label htmlFor="report-cs" className="text-xs text-muted-foreground">CS</Label>
        <Select value={cs} onValueChange={setCs}>
          <SelectTrigger id="report-cs" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua CS</SelectItem>
            {(data?.staff ?? []).map(item => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>}
      <div className="grid gap-1.5">
        <Label htmlFor="report-status" className="text-xs text-muted-foreground">Status</Label>
        <Select value={status} onValueChange={value => setStatus(value as 'all' | 'paid')}>
          <SelectTrigger id="report-status" className="w-full sm:w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="paid">Lunas saja</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button type="button" variant="outline" className="sm:ml-auto" disabled={exporting} onClick={async () => {
        setExporting(true)
        try {
          const result = await exportReport({
            fromDay: window.from, toDay: window.to,
            campaignId: campaignId ?? (campaign === 'all' ? null : Number(campaign)),
            csId: cs === 'all' ? null : Number(cs),
            fundraiser: '', paidOnly: status === 'paid',
          })
          toast.success(`${count(result.rows)} baris diekspor ke ${result.file}.`)
        } catch (problem) {
          toast.error(problem instanceof Error ? problem.message : 'Gagal mengekspor.')
        } finally { setExporting(false) }
      }}><Download />{exporting ? 'Menyiapkan…' : 'Ekspor XLSX'}</Button>
      {sections.length > 1 && <Tabs className="sm:ml-2" value={section?.currency ?? ''} onValueChange={setCurrencyTab}>
        <TabsList aria-label="Mata uang">
          {sections.map(item => <TabsTrigger key={item.currency} value={item.currency}>{item.currency}</TabsTrigger>)}
        </TabsList>
      </Tabs>}
    </div>

    {isLoading && <Skeleton className="h-64 w-full" />}
    {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat laporan.'}</p>}

    {!isLoading && !error && !section && <Card className="py-0"><CardContent className="py-10 text-center text-sm text-muted-foreground">
      Belum ada donasi pada periode dan filter ini.
    </CardContent></Card>}

    {section && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-5">
        <Card className="gap-1 py-5"><CardHeader className="px-5 pb-0"><CardDescription>Terkumpul (lunas)</CardDescription></CardHeader>
          <CardContent className="px-5">
            <p className="text-2xl font-semibold tabular-nums">{money(section.paidPrincipal, section.currency)}</p>
            <p className="text-xs text-muted-foreground">Pokok donasi{section.paidUnique !== '0' ? `; kode unik ${money(section.paidUnique, section.currency)} tidak dihitung` : ''}</p>
          </CardContent></Card>
        <Card className="gap-1 py-5"><CardHeader className="px-5 pb-0"><CardDescription>Donasi lunas</CardDescription></CardHeader>
          <CardContent className="px-5">
            <p className="text-2xl font-semibold tabular-nums">{count(section.paid)}</p>
            <p className="text-xs text-muted-foreground">dari {count(section.submissions)} pengajuan</p>
          </CardContent></Card>
        <Card className="gap-1 py-5"><CardHeader className="px-5 pb-0"><CardDescription>Menunggu</CardDescription></CardHeader>
          <CardContent className="px-5">
            <p className="text-2xl font-semibold tabular-nums">{count(section.waiting)}</p>
            <p className="text-xs text-muted-foreground">{money(section.waitingPayable, section.currency)} belum masuk</p>
          </CardContent></Card>
        <Card className="gap-1 py-5"><CardHeader className="px-5 pb-0"><CardDescription>Closing rate</CardDescription></CardHeader>
          <CardContent className="px-5">
            <p className="text-2xl font-semibold tabular-nums">{percent(section.closingRate)}</p>
            <p className="text-xs text-muted-foreground">Donasi lunas dibagi semua pengajuan (tanpa sampah)</p>
          </CardContent></Card>
        <Card className="gap-1 py-5"><CardHeader className="px-5 pb-0"><CardDescription>Rata-rata donasi</CardDescription></CardHeader>
          <CardContent className="px-5">
            <p className="text-2xl font-semibold tabular-nums">{money(section.averagePaid, section.currency)}</p>
            <p className="text-xs text-muted-foreground">Total pokok lunas dibagi jumlah donasi lunas</p>
          </CardContent></Card>
      </div>

      <Card className="py-5"><CardHeader className="px-5">
        <CardTitle className="text-base">Donasi lunas per hari</CardTitle>
        <CardDescription>{showDay(window.from)} – {showDay(window.to)} · {section.currency} · menurut tanggal lunas (WIB)</CardDescription>
      </CardHeader><CardContent className="px-5"><DailyChart section={section} /></CardContent></Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="py-5"><CardHeader className="px-5">
          <CardTitle className="text-base">Waktu sampai lunas</CardTitle>
          <CardDescription>Dari pengajuan sampai uang diterima</CardDescription>
        </CardHeader><CardContent className="px-5"><Bars rows={section.timeToPay} format={row => percent(row.count / Math.max(section.paid, 1))} /></CardContent></Card>
        <Card className="py-5"><CardHeader className="px-5">
          <CardTitle className="text-base">Metode pembayaran</CardTitle>
          <CardDescription>Jumlah donasi lunas</CardDescription>
        </CardHeader><CardContent className="px-5"><Bars rows={section.methods} /></CardContent></Card>
        <Card className="py-5"><CardHeader className="px-5">
          <CardTitle className="text-base">Perangkat</CardTitle>
          <CardDescription>Berdasarkan pengajuan, bukan kunjungan</CardDescription>
        </CardHeader><CardContent className="px-5"><Bars rows={section.devices} /></CardContent></Card>
      </div>

      <Card className="py-5"><CardHeader className="px-5">
        <CardTitle className="text-base">Sumber (UTM)</CardTitle>
        <CardDescription>Pengajuan yang membawa UTM. Kunjungan tanpa pengajuan tidak dihitung di sini.</CardDescription>
      </CardHeader><CardContent className="px-0 pb-1 sm:px-5">
        {section.utm.length
          ? <Table><TableHeader><TableRow>
            <TableHead>Source</TableHead><TableHead>Medium</TableHead><TableHead>Campaign</TableHead>
            <TableHead className="text-right">Pengajuan</TableHead><TableHead className="text-right">Lunas</TableHead>
            <TableHead className="text-right">Closing</TableHead><TableHead className="text-right">Terkumpul</TableHead>
          </TableRow></TableHeader><TableBody>
            {section.utm.map(row => <TableRow key={`${row.source}|${row.medium}|${row.campaign}`}>
              <TableCell className="font-medium">{row.source || '—'}</TableCell>
              <TableCell>{row.medium || '—'}</TableCell>
              <TableCell>{row.campaign || '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.submissions)}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.paid)}</TableCell>
              <TableCell className="text-right tabular-nums">{percent(row.submissions ? row.paid / row.submissions : 0)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.principal, section.currency)}</TableCell>
            </TableRow>)}
          </TableBody></Table>
          : <p className="px-5 pb-4 text-sm text-muted-foreground">Belum ada pengajuan dengan UTM. Kolom UTM diisi sejak formulir donasi mencatatnya.</p>}
      </CardContent></Card>

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
        {section.byCampaign && <Card className="py-5"><CardHeader className="px-5">
          <CardTitle className="text-base">Per kampanye</CardTitle>
          <CardDescription>{section.currency}</CardDescription>
        </CardHeader><CardContent className="px-0 pb-1 sm:px-5">
          {section.byCampaign.length ? <Table><TableHeader><TableRow>
            <TableHead>Kampanye</TableHead><TableHead className="text-right">Pengajuan</TableHead>
            <TableHead className="text-right">Lunas</TableHead><TableHead className="text-right">Closing</TableHead>
            <TableHead className="text-right">Terkumpul</TableHead>
          </TableRow></TableHeader><TableBody>
            {section.byCampaign.map(row => <TableRow key={row.id}>
              <TableCell className="font-medium">{row.title}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.submissions)}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.paid)}</TableCell>
              <TableCell className="text-right tabular-nums">{percent(row.submissions ? row.paid / row.submissions : 0)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.principal, section.currency)}</TableCell>
            </TableRow>)}
          </TableBody></Table> : <p className="px-5 pb-4 text-sm text-muted-foreground">Belum ada data.</p>}
        </CardContent></Card>}
        {section.byCs && <Card className="py-5"><CardHeader className="px-5">
          <CardTitle className="text-base">Per CS</CardTitle>
          <CardDescription>Rata-rata jam sampai lunas untuk donasi yang ditangani</CardDescription>
        </CardHeader><CardContent className="px-0 pb-1 sm:px-5">
          {section.byCs.length ? <Table><TableHeader><TableRow>
            <TableHead>CS</TableHead><TableHead className="text-right">Pengajuan</TableHead>
            <TableHead className="text-right">Lunas</TableHead><TableHead className="text-right">Closing</TableHead>
            <TableHead className="text-right">Terkumpul</TableHead><TableHead className="text-right">Jam ke lunas</TableHead>
          </TableRow></TableHeader><TableBody>
            {section.byCs.map(row => <TableRow key={row.id}>
              <TableCell className="font-medium">{row.name}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.submissions)}</TableCell>
              <TableCell className="text-right tabular-nums">{count(row.paid)}</TableCell>
              <TableCell className="text-right tabular-nums">{percent(row.submissions ? row.paid / row.submissions : 0)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.principal, section.currency)}</TableCell>
              <TableCell className="text-right tabular-nums">{row.hoursToPaid === null ? '—' : `${count(row.hoursToPaid)} jam`}</TableCell>
            </TableRow>)}
          </TableBody></Table> : <p className="px-5 pb-4 text-sm text-muted-foreground">Belum ada donasi yang ditugaskan.</p>}
        </CardContent></Card>}
      </div>

      <p className="text-xs text-muted-foreground">
        IDR dan MYR tidak pernah dijumlahkan. Donasi di tempat sampah tidak dihitung. Angka berasal dari donasi
        tercatat, termasuk hasil impor. Perhitungan per hari memakai batas hari WIB.
      </p>
    </>}
  </div>
}
