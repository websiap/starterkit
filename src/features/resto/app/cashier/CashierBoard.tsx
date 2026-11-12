/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { BillSummary, Table } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import { BILL_STATUS_LABELS, SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'
import { useFallbackInterval } from '../live'
import NewBillDialog from './NewBillDialog'

function BillLink({ outletId, bill }: { outletId: number; bill: BillSummary }) {
  return <Link to={`/app/resto/o/${outletId}/cashier/${bill.id}`} className="block rounded-md border p-3 text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono font-medium">{bill.number}</span><span className="font-medium">{rupiah(bill.total)}</span></div>
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
      <Badge variant={bill.status === 'OPEN' ? 'outline' : 'secondary'}>{BILL_STATUS_LABELS[bill.status]}</Badge>
      <span>{SERVICE_TYPE_LABELS[bill.serviceType]} · {SERVICE_MODE_LABELS[bill.serviceMode]}</span>
      {bill.customerName && <span>· {bill.customerName}</span>}
      <span>· {bill.itemCount} item</span>
    </div>
  </Link>
}

function Board({ outletId, outletActive }: { outletId: number; outletActive: boolean }) {
  const base = `/api/resto/outlets/${outletId}`
  const poll = useFallbackInterval()
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [`${base}/tables`], refetchInterval: poll })
  const bills = useQuery<{ bills: BillSummary[] }>({ queryKey: [`${base}/bills`], refetchInterval: poll })
  const [creating, setCreating] = useState<{ tableId?: number } | null>(null)
  const error = tables.error ?? bills.error
  const ready = tables.data && bills.data
  const byTable = (id: number) => bills.data?.bills.filter((b) => b.tableId === id) ?? []
  const loose = bills.data?.bills.filter((b) => b.tableId === null) ?? []
  const shownTables = tables.data?.tables.filter((t) => t.active || byTable(t.id).length) ?? []

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Kasir</h1><p className="text-sm text-muted-foreground">Meja terisi selama ada bill yang belum ditutup, termasuk bill yang sudah lunas.</p></div>
      <Button onClick={() => setCreating({})} disabled={!ready || !outletActive}><Plus />Bill baru</Button>
    </div>
    {!outletActive && <Alert role="status"><AlertDescription>Outlet ini nonaktif, jadi bill baru tidak bisa dibuat.</AlertDescription></Alert>}
    {!ready && !error && <Skeleton className="h-40 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <>
      <section className="space-y-3" aria-labelledby="board-tables">
        <h2 id="board-tables" className="text-lg font-semibold">Meja</h2>
        {!shownTables.length && <p className="text-sm text-muted-foreground">Belum ada meja. Supervisor menambahkannya di pengaturan outlet; bill tetap bisa dibuat tanpa meja.</p>}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shownTables.map((t) => {
            const list = byTable(t.id)
            return <li key={t.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><span className="font-semibold">Meja {t.label}</span>{t.area && <span className="text-sm text-muted-foreground"> · {t.area}</span>}{t.capacity && <span className="text-sm text-muted-foreground"> · {t.capacity} kursi</span>}</div>
                <Badge variant={list.length ? 'default' : 'outline'}>{list.length ? `Terisi (${list.length} bill)` : t.active ? 'Kosong' : 'Diarsipkan'}</Badge>
              </div>
              {list.map((b) => <BillLink key={b.id} outletId={outletId} bill={b} />)}
              {t.active && outletActive && <Button variant="outline" size="sm" onClick={() => setCreating({ tableId: t.id })}><Plus />Bill di meja {t.label}</Button>}
            </li>
          })}
        </ul>
      </section>
      <section className="space-y-3" aria-labelledby="board-loose">
        <h2 id="board-loose" className="text-lg font-semibold">Bill tanpa meja</h2>
        {!loose.length && <p className="text-sm text-muted-foreground">Tidak ada bill terbuka tanpa meja.</p>}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{loose.map((b) => <li key={b.id}><BillLink outletId={outletId} bill={b} /></li>)}</ul>
      </section>
    </>}
    {creating && tables.data && <NewBillDialog outletId={outletId} tables={tables.data.tables} tableId={creating.tableId} onClose={() => setCreating(null)} />}
  </div>
}

/** The cashier's starting screen: tables with their open bills, and bills without a table. */
export default function CashierBoard() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang dapat membuka layar kasir.">
    {({ outletId, outlet }) => <Board outletId={outletId} outletActive={outlet.active} />}
  </OutletGate>
}
