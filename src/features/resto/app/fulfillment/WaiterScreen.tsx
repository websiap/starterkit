/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { queryClient, request } from '@/ui/shared'
import type { OccupiedTable, QueueItem, ReadyGroup, ReadyList } from '../../contract'
import OutletGate from '../OutletGate'
import { SERVICE_TYPE_LABELS } from '../cashier/labels'
import Freshness from './Freshness'
import { useFallbackInterval } from '../live'
import { changeItemStatus, timeOf } from './status'

function Group({ group, busy, deliver }: { group: ReadyGroup; busy: Set<number>; deliver: (item: QueueItem) => void }) {
  const first = group.items[0]
  const title = group.kind === 'TABLE' ? `Meja ${group.tableLabel}` : first.serviceType === 'TAKEAWAY' ? `${SERVICE_TYPE_LABELS.TAKEAWAY} · ${group.billNumber}` : `Tanpa meja · ${group.billNumber}`
  return <li className="space-y-2 rounded-lg border p-3">
    <h2 className="text-lg font-semibold">{title}{group.kind === 'BILL' && first.customerName ? ` · ${first.customerName}` : ''}</h2>
    <ul className="divide-y">
      {group.items.map((i) => <li key={i.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <div className="text-lg font-medium">{i.qty} × {i.name}</div>
          {i.modifiers.length > 0 && <div className="text-sm">{i.modifiers.join(', ')}</div>}
          {i.note && <div className="text-sm font-medium">Catatan: {i.note}</div>}
          <div className="text-xs text-muted-foreground">{group.kind === 'TABLE' && <span className="font-mono">{i.billNumber} · </span>}{i.stationName ?? 'Tanpa dapur'} · siap {timeOf(i.statusChangedAt)}</div>
        </div>
        <Button className="h-12 shrink-0 text-base sm:min-w-36" disabled={busy.has(i.id)} onClick={() => deliver(i)}>{busy.has(i.id) ? 'Memproses…' : 'Sudah diantar'}</Button>
      </li>)}
    </ul>
  </li>
}

function Board({ outletId, waiterScreen }: { outletId: number; waiterScreen: boolean }) {
  const poll = useFallbackInterval()
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const ready = useQuery<ReadyList>({ queryKey: [`/api/resto/outlets/${outletId}/ready`], refetchInterval: poll, enabled: waiterScreen })
  const deliver = async (item: QueueItem) => {
    setBusy((b) => new Set(b).add(item.id))
    try { await changeItemStatus(outletId, item, 'DELIVERED'); toast.success(`${item.name} diantar.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah status.') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(item.id); return n }) }
  }
  const tables = useQuery<{ tables: OccupiedTable[] }>({ queryKey: [`/api/resto/outlets/${outletId}/tables/occupied`], refetchInterval: poll })
  const release = async (t: OccupiedTable) => {
    setBusy((b) => new Set(b).add(-t.id))
    try { await request(`/api/resto/outlets/${outletId}/tables/${t.id}/release`, 'POST', {}); toast.success(`Meja ${t.label} dilepas.`) }
    catch (error) { void queryClient.invalidateQueries(); toast.error(error instanceof Error ? error.message : 'Gagal melepas meja.') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(-t.id); return n }) }
  }
  return <div className="space-y-4">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Siap diantar</h1><p className="text-sm text-muted-foreground">Dikelompokkan per meja, atau per pesanan untuk bawa pulang. Yang paling lama siap ada di atas.</p></div>
    {!waiterScreen && <Alert role="status"><AlertDescription>Outlet ini tidak memakai layar pelayan: pesanan yang selesai dari dapur langsung dianggap diantar. Supervisor dapat mengubahnya di Pengaturan outlet → Alur pesanan.</AlertDescription></Alert>}
    {waiterScreen && <Freshness query={ready} />}
    {waiterScreen && ready.isPending && <Skeleton className="h-40 w-full" />}
    {ready.data && !ready.data.groups.length && <p className="text-sm text-muted-foreground">Belum ada pesanan yang siap diantar.</p>}
    {ready.data && <ul className="grid gap-3 lg:grid-cols-2">{ready.data.groups.map((g) => <Group key={g.key} group={g} busy={busy} deliver={deliver} />)}</ul>}
    <section className="space-y-3" aria-labelledby="occupied"><h2 id="occupied" className="text-lg font-semibold">Meja terisi</h2>
      {tables.data && !tables.data.tables.length && <p className="text-sm text-muted-foreground">Tidak ada meja terisi.</p>}
      <ul className="grid gap-3 lg:grid-cols-2">{tables.data?.tables.map((t) => <li key={t.id} className="space-y-2 rounded-lg border p-3">
        <div className="font-semibold">Meja {t.label}{t.area ? ` · ${t.area}` : ''} <span className="font-normal text-muted-foreground">({t.bills.length} pesanan)</span></div>
        {t.canRelease ? <p className="text-sm">Semua pesanan lunas dan semua item sudah diantar.</p> : <ul className="text-sm text-muted-foreground">{t.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
        <Button className="h-12" disabled={!t.canRelease || busy.has(-t.id)} onClick={() => void release(t)}>{busy.has(-t.id) ? 'Memproses…' : `Lepas meja ${t.label}`}</Button>
      </li>)}</ul>
    </section>
  </div>
}

/** Ready lines for waiters (and cashier-level roles), delivered one by one. */
export default function WaiterScreen() {
  return <OutletGate roles={['waiter', 'cashier']} denied="Hanya pelayan, kasir, supervisor, dan admin perusahaan yang dapat membuka layar antar.">
    {({ outletId, outlet }) => <Board outletId={outletId} waiterScreen={outlet.flow.waiterScreen} />}
  </OutletGate>
}
