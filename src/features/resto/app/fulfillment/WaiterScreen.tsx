/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { QueueItem, ReadyGroup, ReadyList } from '../../contract'
import OutletGate from '../OutletGate'
import { SERVICE_TYPE_LABELS } from '../cashier/labels'
import Freshness from './Freshness'
import { POLL_MS, changeItemStatus, timeOf } from './status'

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

function Board({ outletId }: { outletId: number }) {
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const ready = useQuery<ReadyList>({ queryKey: [`/api/resto/outlets/${outletId}/ready`], refetchInterval: POLL_MS })
  const deliver = async (item: QueueItem) => {
    setBusy((b) => new Set(b).add(item.id))
    try { await changeItemStatus(outletId, item, 'DELIVERED'); toast.success(`${item.name} diantar.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah status.') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(item.id); return n }) }
  }
  return <div className="space-y-4">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Siap diantar</h1><p className="text-sm text-muted-foreground">Dikelompokkan per meja, atau per bill untuk bawa pulang. Yang paling lama siap ada di atas.</p></div>
    <Freshness query={ready} />
    {ready.isPending && <Skeleton className="h-40 w-full" />}
    {ready.data && !ready.data.groups.length && <p className="text-sm text-muted-foreground">Belum ada pesanan yang siap diantar.</p>}
    {ready.data && <ul className="grid gap-3 lg:grid-cols-2">{ready.data.groups.map((g) => <Group key={g.key} group={g} busy={busy} deliver={deliver} />)}</ul>}
  </div>
}

/** Ready lines for waiters (and cashier-level roles), delivered one by one. */
export default function WaiterScreen() {
  return <OutletGate roles={['waiter', 'cashier']} denied="Hanya pelayan, kasir, supervisor, dan admin perusahaan yang dapat membuka layar antar.">
    {({ outletId }) => <Board outletId={outletId} />}
  </OutletGate>
}
