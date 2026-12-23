/** @jsxImportSource react */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Copy, FileSpreadsheet, Lock, LockOpen, Printer, Send } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { ListPage } from '@/features/list/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { DIRECTION_LABEL, METHOD_LABEL, longDate, monthName, reportMessage, rupiah, type EntryRow, type Report } from '../contract'
import { Field, Load, Money, MonthSelect, Section } from './bits'
import { useCash } from './Cash'
import { useMe } from './me'

export default function ReportPage() {
  const { today } = useMe()
  const [params, setParams] = useSearchParams()
  const month = params.get('bulan') || today.slice(0, 7)
  if (!month) return null
  return <Load<Report> key={month} url={`/api/bukuwarga/reports/${month}`}>{report => <View report={report} picker={<MonthSelect today={today} value={month} onChange={value => setParams(value ? { bulan: value } : {})} />} />}</Load>
}

/** A payment's note names its house, so the sheet leaves it out: this file may go to the residents' group. */
async function download(report: Report) {
  const items: EntryRow[] = []
  for (let page = 1; ; page++) {
    const part = await request<ListPage<EntryRow>>(`/api/bukuwarga/cash/entries?bulan=${report.month}&sort=date&size=100&page=${page}`)
    items.push(...part.items)
    if (!part.items.length || items.length >= part.total) break
  }
  const { xlsxFile } = await import('./xlsx-write')
  const bytes = xlsxFile([
    { name: 'Laporan', widths: [36, 18], rows: [[`Laporan kas ${monthName(report.month)}`, report.community.name], ['Saldo awal', report.opening], [null], ['Pemasukan', null], ...report.income.map(row => [row.name, row.amount]), ['Jumlah pemasukan', report.totalIn], [null], ['Pengeluaran', null], ...report.expense.map(row => [row.name, row.amount]), ['Jumlah pengeluaran', report.totalOut], [null], ['Saldo akhir', report.closing], ['Rumah lunas', report.houses.paid], ['Rumah ditagih', report.houses.charged]] },
    { name: 'Catatan', widths: [14, 14, 20, 12, 16, 16, 44], rows: [['Tanggal', 'Jenis', 'Kategori', 'Cara', 'Masuk', 'Keluar', 'Catatan'], ...items.filter(row => !row.voided).map(row => [row.date, DIRECTION_LABEL[row.direction], row.category, METHOD_LABEL[row.method], row.direction === 'in' ? row.amount : null, row.direction === 'out' ? row.amount : null, row.fromPayment ? '' : row.note])] },
  ])
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  Object.assign(document.createElement('a'), { href: url, download: `laporan-kas-${report.month}.xlsx` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function View({ report, picker }: { report: Report; picker: React.ReactNode }) {
  const { can, today } = useMe()
  const cash = useCash()
  const [asking, setAsking] = useState<'close' | 'reopen' | null>(null)
  const month = monthName(report.month), message = reportMessage(report), url = `/api/bukuwarga/reports/${report.month}`
  const table = (title: string, rows: Report['income'], total: number, empty: string) => <Section title={title}>
    {rows.length ? <dl className="space-y-2 text-sm">{rows.map(row => <div key={row.name} className="flex justify-between gap-4"><dt>{row.name}</dt><dd><Money value={row.amount} /></dd></div>)}
      <div className="flex justify-between gap-4 border-t pt-2 font-semibold"><dt>Jumlah</dt><dd><Money value={total} /></dd></div></dl> : <p className="text-sm text-muted-foreground">{empty}</p>}
  </Section>
  return <div className="space-y-6">
    <PageHeader title={<span className="flex flex-wrap items-center gap-2">Laporan {month}{report.closed && <Badge variant="secondary"><Lock />Ditutup</Badge>}</span>}
      description={report.closed ? `Ditutup oleh ${report.closed.by} pada ${longDate(report.closed.at)}. Catatan sampai akhir bulan ini tidak bisa berubah.` : 'Laporan tidak pernah menyebut rumah yang menunggak.'}
      actions={<>{picker}
        <Button variant="outline" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')}><Send />Kirim ke WA</Button>
        <RowActions label="Aksi laporan" actions={[
          { label: 'Salin teks', icon: Copy, onSelect: () => void navigator.clipboard.writeText(message).then(() => toast.success('Teks laporan disalin.'), () => toast.error('Teks tidak bisa disalin.')) },
          { label: 'Cetak atau PDF', icon: Printer, to: `/cetak/laporan/${report.month}`, external: true },
          { label: 'Unduh Excel', icon: FileSpreadsheet, onSelect: () => void download(report).catch((error: Error) => toast.error(error.message)) },
        ]} /></>} />
    <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-4 sm:grid-cols-4">
      {([['Saldo awal', report.opening], ['Pemasukan', report.totalIn], ['Pengeluaran', report.totalOut], ['Saldo akhir', report.closing]] as const).map(([label, value], i) => <div key={label} className="flex items-baseline justify-between gap-3 sm:block"><div className="text-sm text-muted-foreground">{label}</div><Money value={value} className={i === 3 ? 'text-xl font-semibold' : 'text-lg'} /></div>)}
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {table('Pemasukan', report.income, report.totalIn, 'Tidak ada pemasukan.')}
      {table('Pengeluaran', report.expense, report.totalOut, 'Tidak ada pengeluaran.')}
    </div>
    <Section title="Iuran bulan ini"><p className="text-sm">{report.houses.charged ? <><b>{report.houses.paid}</b> dari <b>{report.houses.charged}</b> rumah sudah lunas.</> : 'Tidak ada rumah yang ditagih bulan ini.'}</p></Section>
    {can('cash') && cash?.nextClose === report.month && report.month < today.slice(0, 7) && <Section title="Tutup bulan" description={`Setelah ditutup, catatan dan pembayaran sampai akhir ${month} tidak bisa ditambah atau dibatalkan.`} actions={<Button size="sm" onClick={() => setAsking('close')}><Lock />Tutup {month}</Button>}>
      <p className="text-sm text-muted-foreground">Cocokkan saldo akhir dengan uang yang ada lebih dulu.</p></Section>}
    {can('cash') && !report.closed && cash?.nextClose && cash.nextClose < report.month && <p className="text-sm text-muted-foreground">Bulan berikutnya yang bisa ditutup: {monthName(cash.nextClose)}.</p>}
    {can('admin') && cash?.lastClosed === report.month && <Button variant="outline" onClick={() => setAsking('reopen')}><LockOpen />Buka lagi {month}</Button>}
    <ConfirmDialog open={asking === 'close'} onOpenChange={open => { if (!open) setAsking(null) }} title={`Tutup ${month}?`} description={`Saldo akhir ${rupiah(report.closing)}. Hanya admin yang bisa membukanya lagi.`} confirmLabel="Tutup bulan" onConfirm={async () => { await request(`${url}/close`, 'POST', {}); toast.success(`${month} ditutup.`) }} />
    {asking === 'reopen' && <FormDialog title={`Buka lagi ${month}?`} description="Alasannya tercatat di riwayat." submit="Buka lagi" busyLabel="Membuka…" onClose={() => setAsking(null)} onSubmit={async data => { await request(`${url}/reopen`, 'POST', { reason: data.get('reason') }); toast.success(`${month} dibuka lagi.`); setAsking(null) }}>
      <Field label="Alasan" htmlFor="reason"><Input id="reason" name="reason" required maxLength={200} autoComplete="off" /></Field></FormDialog>}
  </div>
}
