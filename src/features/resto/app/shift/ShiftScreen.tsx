/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, Lock, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { request } from '@/ui/shared'
import { satisfies, type CashKind, type MeOutlet, type Shift, type ShiftRecap } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import { ResponsiveTable } from '../MobileCards'
import { METHOD_LABELS } from '../cashier/PaymentDialog'
import { CashDialog, CloseShiftDialog, differenceText, OpenShiftDialog, shiftsUrl, useCurrentShift } from './ShiftDialogs'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const at = (iso: string | null) => iso ? when.format(new Date(iso)) : '—'
/** Last report day for a shift: its closing day (or today), a day later to cover outlets ahead of UTC, never before it opened. */
function reportEnd(s: Shift) {
  const end = new Date(Date.parse(s.closedAt ?? new Date().toISOString()) + 86_400_000).toISOString().slice(0, 10)
  return end < s.businessDate ? s.businessDate : end
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex justify-between gap-4 py-1"><span className="text-muted-foreground">{label}</span><span className={strong ? 'font-semibold' : ''}>{value}</span></div>
}

/** The printable recap of a shift. Without totals (the owner's open shift) it shows only what is not a count. */
export function Recap({ outletId, recap }: { outletId: number; recap: ShiftRecap }) {
  const s = recap.shift
  const t = recap.totals
  return <section className="max-w-xl space-y-3 rounded-lg border p-4 text-sm print:border-0" aria-label={`Rekap shift ${s.number}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><div className="font-mono font-semibold">{s.number}</div><div className="text-muted-foreground">Kasir {s.userName}</div></div>
      {s.closedAt ? <Badge variant="secondary">{s.forced ? `Ditutup paksa oleh ${s.closedByName}` : 'Ditutup'}</Badge> : <Badge>Terbuka</Badge>}
    </div>
    <div className="divide-y">
      <Row label="Dibuka" value={at(s.openedAt)} />
      {s.closedAt && <Row label="Ditutup" value={at(s.closedAt)} />}
      <Row label="Modal awal" value={rupiah(s.openingFloat)} />
      {t && <>
        <Row label="Nota dibayar" value={String(t.billCount)} />
        <Row label="Penjualan" value={rupiah(t.sales)} strong />
        {t.payments.map((p) => <Row key={p.method} label={`· ${METHOD_LABELS[p.method]}`} value={rupiah(p.amount)} />)}
      </>}
    </div>
    {recap.movements.length > 0 && <div className="space-y-1"><div className="font-medium">Kas masuk dan keluar</div>
      {recap.movements.map((m) => <div key={m.id} className="flex justify-between gap-4"><span>{m.kind === 'IN' ? 'Masuk' : 'Keluar'} · {m.reason} <span className="text-muted-foreground">({at(m.at)})</span></span><span>{m.kind === 'IN' ? '+' : '−'}{rupiah(m.amount)}</span></div>)}
    </div>}
    {t && s.expected !== null && <div className="divide-y border-t pt-1">
      {t.refunds.count > 0 && <Row label={`Refund tunai (${t.refunds.count})`} value={`−${rupiah(t.refunds.cash)}`} />}
      <Row label="Uang tunai seharusnya" value={rupiah(s.expected)} />
      {s.counted !== null && <Row label="Uang tunai dihitung" value={rupiah(s.counted)} />}
      {s.difference !== null && <Row label="Selisih" value={differenceText(s.difference)} strong />}
      {s.note && <Row label={s.forced ? 'Alasan' : 'Catatan'} value={s.note} />}
    </div>}
    {t && t.paidVoids.count > 0 && <p className="text-muted-foreground">Void setelah bayar: {t.paidVoids.count} item, {rupiah(t.paidVoids.amount)} (tidak mengurangi penjualan).</p>}
    {!t && <p className="text-muted-foreground">Total penjualan dan uang seharusnya baru terlihat setelah Anda menghitung uang saat menutup shift.</p>}
    {t && <div className="flex flex-wrap gap-2 print:hidden">
      <Button variant="outline" onClick={() => window.print()}><Printer />Cetak rekap</Button>
      <Button asChild variant="outline"><Link to={`/app/resto/o/${outletId}/report?shiftId=${s.id}&from=${s.businessDate}&to=${reportEnd(s)}`}>Lihat di laporan</Link></Button>
    </div>}
  </section>
}

type Dialog = { kind: 'open' } | { kind: 'cash'; cash: CashKind; shiftId: number } | { kind: 'close'; recap: ShiftRecap; force?: boolean }

function MyShift({ outletId, onDialog, closed }: { outletId: number; onDialog: (d: Dialog) => void; closed: ShiftRecap | null }) {
  const current = useCurrentShift(outletId)
  if (current.isPending) return <Skeleton className="h-32 w-full" />
  if (current.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{current.error.message}</AlertDescription></Alert>
  const recap = current.data.recap
  if (!recap) return <div className="space-y-4">
    {closed && <Recap outletId={outletId} recap={closed} />}
    <div className="max-w-xl space-y-3 rounded-lg border border-dashed p-4">
      <p className="text-sm">Anda belum membuka shift di outlet ini. Shift diperlukan untuk menerima pembayaran.</p>
      <Button className="h-11" onClick={() => onDialog({ kind: 'open' })}>Buka shift</Button>
    </div>
  </div>
  return <div className="space-y-3">
    <Recap outletId={outletId} recap={recap} />
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => onDialog({ kind: 'cash', cash: 'IN', shiftId: recap.shift.id })}><ArrowDownToLine />Kas masuk</Button>
      <Button variant="outline" onClick={() => onDialog({ kind: 'cash', cash: 'OUT', shiftId: recap.shift.id })}><ArrowUpFromLine />Kas keluar</Button>
      <Button onClick={() => onDialog({ kind: 'close', recap })}><Lock />Tutup shift</Button>
    </div>
  </div>
}

/** Every shift of the outlet with filters, for supervisors and company admins: open any recap, force-close a forgotten shift. */
function AllShifts({ outletId, onDialog, onView }: { outletId: number; onDialog: (d: Dialog) => void; onView: (id: number) => void }) {
  const [status, setStatus] = useState<'all' | 'open' | 'closed'>('all')
  const [difference, setDifference] = useState(false)
  const query = new URLSearchParams({ ...(status === 'all' ? {} : { status }), ...(difference ? { difference: '1' } : {}) }).toString()
  const list = useQuery<{ shifts: Shift[] }>({ queryKey: [`${shiftsUrl(outletId)}${query ? `?${query}` : ''}`] })
  const forceClose = async (s: Shift) => {
    const { recap } = await request<{ recap: ShiftRecap }>(`${shiftsUrl(outletId)}/${s.id}`)
    onDialog({ kind: 'close', recap, force: true })
  }
  return <section className="space-y-3 print:hidden" aria-labelledby="all-shifts">
    <h2 id="all-shifts" className="text-lg font-semibold">Semua shift</h2>
    <div className="flex flex-wrap items-end gap-4">
      <div className="space-y-1"><Label htmlFor="shift-status">Status</Label>
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger id="shift-status" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua</SelectItem><SelectItem value="open">Terbuka</SelectItem><SelectItem value="closed">Ditutup</SelectItem></SelectContent>
        </Select></div>
      <div className="flex items-center gap-2 pb-2"><Switch id="shift-diff" checked={difference} onCheckedChange={setDifference} /><Label htmlFor="shift-diff">Hanya yang ada selisih</Label></div>
    </div>
    {list.isPending && <Skeleton className="h-24 w-full" />}
    {list.isError && <Alert variant="destructive" role="alert"><AlertDescription>{list.error.message}</AlertDescription></Alert>}
    {list.data && (() => {
      const renderShiftActions = (s: Shift) => <>
        <Button size="sm" variant="outline" onClick={() => onView(s.id)}>Rekap</Button>
        {!s.closedAt && <Button size="sm" variant="destructive" onClick={() => void forceClose(s)}>Tutup paksa</Button>}
      </>
      const statusText = (s: Shift) => s.closedAt ? (s.forced ? 'Ditutup paksa' : 'Ditutup') : 'Terbuka'
      return <ResponsiveTable
        rows={list.data.shifts}
        rowKey={(s) => s.id}
        empty="Tidak ada shift."
        cardTitle={(s) => <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-medium">{s.number}</span>
          <Badge variant={s.closedAt ? 'secondary' : 'default'}>{statusText(s)}</Badge>
        </div>}
        cardFields={[
          { id: 'user', label: 'Kasir', cell: (s) => s.userName },
          { id: 'opened', label: 'Dibuka', cell: (s) => at(s.openedAt) },
          { id: 'diff', label: 'Selisih', className: 'font-medium tabular-nums', cell: (s) => s.difference === null ? '—' : differenceText(s.difference) },
        ]}
        cardFooter={renderShiftActions}
        columns={[
          { id: 'number', header: 'Shift', cellClassName: 'font-mono', cell: (s) => s.number },
          { id: 'user', header: 'Kasir', cell: (s) => s.userName },
          { id: 'opened', header: 'Dibuka', cell: (s) => at(s.openedAt) },
          { id: 'status', header: 'Status', cell: statusText },
          { id: 'diff', header: 'Selisih', headerClassName: 'text-right', cellClassName: 'text-right tabular-nums', cell: (s) => s.difference === null ? '—' : differenceText(s.difference) },
        ]}
        actions={(s) => <span className="space-x-2">{renderShiftActions(s)}</span>}
      />
    })()}
  </section>
}

function Viewed({ outletId, shiftId }: { outletId: number; shiftId: number }) {
  const shift = useQuery<{ recap: ShiftRecap }>({ queryKey: [`${shiftsUrl(outletId)}/${shiftId}`] })
  if (shift.isPending) return <Skeleton className="h-32 w-full" />
  if (shift.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{shift.error.message}</AlertDescription></Alert>
  return <Recap outletId={outletId} recap={shift.data.recap} />
}

function Screen({ outletId, outlet }: { outletId: number; outlet: MeOutlet }) {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [closed, setClosed] = useState<ShiftRecap | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const manager = satisfies(outlet.role, 'supervisor')
  const done = () => setDialog(null)
  return <div className="max-w-5xl space-y-8">
    <div className="space-y-1 print:hidden"><h1 className="text-2xl font-semibold tracking-tight">Shift kasir</h1><p className="text-sm text-muted-foreground">Buka shift dengan modal awal, catat kas masuk dan keluar, lalu hitung uang saat menutup.</p></div>
    <section className="space-y-3" aria-labelledby="my-shift"><h2 id="my-shift" className="text-lg font-semibold print:hidden">Shift saya</h2>
      <MyShift outletId={outletId} onDialog={setDialog} closed={closed} />
    </section>
    {manager && <AllShifts outletId={outletId} onDialog={setDialog} onView={setViewing} />}
    {manager && <Sheet open={viewing !== null} onOpenChange={(open) => { if (!open) setViewing(null) }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Rekap shift</SheetTitle>
          <SheetDescription>Rincian penjualan, pergerakan kas, dan perhitungan tunai.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {viewing !== null && <Viewed outletId={outletId} shiftId={viewing} />}
        </div>
      </SheetContent>
    </Sheet>}
    {dialog?.kind === 'open' && <OpenShiftDialog outletId={outletId} onDone={() => { setClosed(null); done() }} onClose={done} />}
    {dialog?.kind === 'cash' && <CashDialog outletId={outletId} shiftId={dialog.shiftId} kind={dialog.cash} onClose={done} />}
    {dialog?.kind === 'close' && <CloseShiftDialog outletId={outletId} recap={dialog.recap} force={dialog.force} onClose={done}
      onDone={(recap) => { if (dialog.force) setViewing(recap.shift.id); else setClosed(recap); done() }} />}
  </div>
}

/** Cashier shifts at one outlet: the caller's own shift, and for supervisors and company admins every shift. */
export default function ShiftScreen() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang punya shift kasir.">
    {({ outletId, outlet }) => <Screen outletId={outletId} outlet={outlet} />}
  </OutletGate>
}
