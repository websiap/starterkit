/** @jsxImportSource react */
import { useState } from 'react'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { PaymentMethod, Totals } from '../../contract'
import { rupiah } from '../format'
import { METHOD_LABELS } from '../cashier/PaymentDialog'

const today = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in the device's local time zone

/** The date range of a report, defaulting to today. Dates are the outlet-local business dates the server stores. */
export function useRange(initial?: { from: string | null; to: string | null }) {
  const [from, setFrom] = useState(initial?.from ?? today())
  const [to, setTo] = useState(initial?.to ?? today())
  return { from, to, setFrom, setTo, valid: /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to }
}

export function RangeFields({ range }: { range: ReturnType<typeof useRange> }) {
  return <div className="flex flex-wrap items-end gap-3">
    <div className="space-y-1"><Label htmlFor="rp-from">Dari</Label><Input id="rp-from" type="date" value={range.from} max={range.to || undefined} onChange={(e) => range.setFrom(e.target.value)} /></div>
    <div className="space-y-1"><Label htmlFor="rp-to">Sampai</Label><Input id="rp-to" type="date" value={range.to} min={range.from || undefined} onChange={(e) => range.setTo(e.target.value)} /></div>
    {!range.valid && <p className="text-sm text-destructive" role="alert">Pilih rentang tanggal yang benar (dari tidak melebihi sampai).</p>}
  </div>
}

/** Sales, per-method totals, and paid voids. Paid voids are shown apart because they never reduce sales. */
export function TotalsView({ totals }: { totals: Totals }) {
  return <div className="space-y-4">
    <dl className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Total penjualan</dt><dd className="text-2xl font-semibold">{rupiah(totals.sales)}</dd></div>
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Pesanan lunas</dt><dd className="text-2xl font-semibold">{totals.billCount}</dd></div>
      <div className="rounded-lg border p-3"><dt className="text-sm text-muted-foreground">Void setelah bayar</dt><dd className="text-2xl font-semibold">{totals.paidVoids.count}</dd><dd className="text-sm text-muted-foreground">{rupiah(totals.paidVoids.amount)} · tidak mengurangi penjualan</dd></div>
    </dl>
    <Table aria-label="Penjualan per metode pembayaran">
      <TableHeader><TableRow><TableHead>Metode</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
      <TableBody>
        {!totals.payments.length && <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">Tidak ada pembayaran pada rentang ini.</TableCell></TableRow>}
        {totals.payments.map((p) => <TableRow key={p.method}><TableCell>{METHOD_LABELS[p.method as PaymentMethod]}</TableCell><TableCell className="text-right">{rupiah(p.amount)}</TableCell></TableRow>)}
      </TableBody>
    </Table>
    <p className="text-xs text-muted-foreground">Jumlah per metode adalah alokasi pembayaran ke penjualan; uang kembalian tunai tidak dihitung.</p>
  </div>
}
