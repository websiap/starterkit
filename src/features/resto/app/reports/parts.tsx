/** @jsxImportSource react */
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { PaymentMethod, Totals } from '../../contract'
import { rupiah } from '../format'
import { METHOD_LABELS } from '../cashier/PaymentDialog'
import { csvText } from './csv'

const localDate = (date: Date) => date.toLocaleDateString('en-CA') // YYYY-MM-DD in device local time
const today = () => localDate(new Date())

function presetRanges() {
  const now = new Date()
  const t = localDate(now)
  const yest = new Date(now); yest.setDate(now.getDate() - 1)
  const week = new Date(now); week.setDate(now.getDate() - 6)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  return [
    { label: 'Hari ini', from: t, to: t },
    { label: 'Kemarin', from: localDate(yest), to: localDate(yest) },
    { label: '7 hari', from: localDate(week), to: t },
    { label: 'Bulan ini', from: localDate(monthStart), to: t },
  ]
}

/** Downloads rows as a UTF-8 BOM CSV file that opens cleanly in Excel and Google Sheets. */
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const blob = new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** The date range of a report, defaulting to today. Dates are the outlet-local business dates the server stores. */
export function useRange(initial?: { from: string | null; to: string | null }) {
  const [from, setFrom] = useState(initial?.from ?? today())
  const [to, setTo] = useState(initial?.to ?? today())
  return { from, to, setFrom, setTo, valid: /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to }
}

export function RangeFields({ range }: { range: ReturnType<typeof useRange> }) {
  const presets = presetRanges()
  return <div className="space-y-2.5">
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rentang tanggal cepat">
      {presets.map((p) => {
        const active = range.from === p.from && range.to === p.to
        return <Button key={p.label} type="button" size="sm" variant={active ? 'default' : 'outline'}
          onClick={() => { range.setFrom(p.from); range.setTo(p.to) }}>
          {p.label}
        </Button>
      })}
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5"><Label htmlFor="rp-from">Dari</Label><Input id="rp-from" type="date" value={range.from} max={range.to || undefined} onChange={(e) => range.setFrom(e.target.value)} /></div>
      <div className="grid gap-1.5"><Label htmlFor="rp-to">Sampai</Label><Input id="rp-to" type="date" value={range.to} min={range.from || undefined} onChange={(e) => range.setTo(e.target.value)} /></div>
      {!range.valid && <p className="text-sm text-destructive" role="alert">Pilih rentang tanggal yang benar (dari tidak melebihi sampai).</p>}
    </div>
  </div>
}

/** Sales, per-method totals, and paid voids. Paid voids are shown apart because they never reduce sales. */
export function TotalsView({ totals }: { totals: Totals }) {
  return <div className="space-y-4">
    <dl className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Total penjualan</dt><dd className="text-2xl font-semibold tabular-nums">{rupiah(totals.sales)}</dd></div>
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Pesanan lunas</dt><dd className="text-2xl font-semibold tabular-nums">{totals.billCount}</dd></div>
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Void setelah bayar</dt><dd className="text-2xl font-semibold tabular-nums">{totals.paidVoids.count}</dd><dd className="text-sm text-muted-foreground">{rupiah(totals.paidVoids.amount)} · tidak mengurangi penjualan</dd></div>
    </dl>
    {totals.refunds.count > 0 && <dl className="grid gap-3 sm:grid-cols-2" aria-label="Refund">
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Refund ({totals.refunds.count})</dt><dd className="text-lg font-semibold tabular-nums">{rupiah(totals.refunds.amount)}</dd></div>
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Penjualan bersih</dt><dd className="text-lg font-semibold tabular-nums">{rupiah(totals.sales - totals.refunds.amount)}</dd></div>
    </dl>}
    {(totals.discount || totals.service || totals.tax || totals.rounding) !== 0 && <dl className="grid gap-3 sm:grid-cols-4" aria-label="Rincian penjualan">
      {([['Diskon diberikan', totals.discount], ['Biaya layanan', totals.service], ['PB1', totals.tax], ['Pembulatan', totals.rounding]] as const).map(([label, amount]) =>
        <div key={label} className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{rupiah(amount)}</dd></div>)}
    </dl>}
    <Table aria-label="Penjualan per metode pembayaran">
      <TableHeader><TableRow><TableHead>Metode</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
      <TableBody>
        {!totals.payments.length && <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">Tidak ada pembayaran pada rentang ini.</TableCell></TableRow>}
        {totals.payments.map((p) => <TableRow key={p.method}><TableCell>{METHOD_LABELS[p.method as PaymentMethod]}</TableCell><TableCell className="text-right tabular-nums">{rupiah(p.amount)}</TableCell></TableRow>)}
      </TableBody>
    </Table>
    <p className="text-xs text-muted-foreground">Jumlah per metode adalah alokasi pembayaran ke penjualan, sebelum refund; uang kembalian tunai tidak dihitung.</p>
  </div>
}
