/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { ItemStatus, KitchenQueue, QueueItem } from '../../contract'
import OutletGate from '../OutletGate'
import { SERVICE_TYPE_LABELS } from '../cashier/labels'
import Freshness from './Freshness'
import { useFallbackInterval } from '../live'
import { changeItemStatus, timeOf } from './status'

const NEXT: Partial<Record<ItemStatus, { to: ItemStatus; label: string }>> = { SENT: { to: 'IN_PREP', label: 'Mulai disiapkan' }, IN_PREP: { to: 'READY', label: 'Tandai siap' } }
const COLUMNS: { status: ItemStatus; title: string }[] = [{ status: 'SENT', title: 'Baru masuk' }, { status: 'IN_PREP', title: 'Sedang disiapkan' }]
const where = (i: QueueItem) => i.serviceType === 'TAKEAWAY' ? SERVICE_TYPE_LABELS.TAKEAWAY : i.tableLabel ? `Meja ${i.tableLabel}` : 'Tanpa meja'

function Card({ item, busy, run }: { item: QueueItem; busy: boolean; run: (item: QueueItem, to: ItemStatus) => void }) {
  const next = NEXT[item.status]!
  return <li className="space-y-2 rounded-lg border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="font-mono font-medium">{item.billNumber}</span>
      <span className="font-medium">{where(item)}{item.customerName ? ` · ${item.customerName}` : ''}</span>
    </div>
    <div className="text-xl font-semibold">{item.qty} × {item.name}</div>
    {item.modifiers.length > 0 && <div className="text-sm">{item.modifiers.join(', ')}</div>}
    {item.note && <div className="text-sm font-medium">Catatan: {item.note}</div>}
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant="secondary">{item.stationName}</Badge><span>Masuk {timeOf(item.sentAt)}</span>
      {item.status === 'IN_PREP' && <span>· Mulai {timeOf(item.statusChangedAt)}</span>}
    </div>
    <Button className="h-12 w-full text-base" disabled={busy} onClick={() => run(item, next.to)}>{busy ? 'Memproses…' : next.label}</Button>
  </li>
}

function Board({ outletId }: { outletId: number }) {
  const poll = useFallbackInterval()
  const [station, setStation] = useState<number | null>(null)
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const url = `/api/resto/outlets/${outletId}/queue${station === null ? '' : `?stationId=${station}`}`
  const queue = useQuery<KitchenQueue>({ queryKey: [url], refetchInterval: poll })
  const run = async (item: QueueItem, to: ItemStatus) => {
    setBusy((b) => new Set(b).add(item.id))
    try { await changeItemStatus(outletId, item, to); toast.success(to === 'READY' ? `${item.name} siap diantar.` : `${item.name} mulai disiapkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah status.') }
    finally { setBusy((b) => { const n = new Set(b); n.delete(item.id); return n }) }
  }
  const stations = queue.data?.stations ?? []

  return <div className="space-y-4">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Dapur</h1><p className="text-sm text-muted-foreground">Pesanan tertua di atas. Item yang siap pindah ke layar pelayan.</p></div>
    <Freshness query={queue} />
    {queue.isPending && <Skeleton className="h-40 w-full" />}
    {queue.data && !stations.length && <Alert role="status"><AlertDescription>Anda belum ditugaskan ke stasiun dapur mana pun. Minta supervisor menugaskan stasiun di pengaturan outlet.</AlertDescription></Alert>}
    {stations.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih stasiun">
      <Button variant={station === null ? 'default' : 'outline'} aria-pressed={station === null} className="h-11" onClick={() => setStation(null)}>Semua stasiun</Button>
      {stations.map((s) => <Button key={s.id} variant={station === s.id ? 'default' : 'outline'} aria-pressed={station === s.id} className="h-11" onClick={() => setStation(s.id)}>{s.name}</Button>)}
    </div>}
    {queue.data && stations.length > 0 && <div className="grid gap-6 lg:grid-cols-2">
      {COLUMNS.map((col) => {
        const items = queue.data.items.filter((i) => i.status === col.status)
        return <section key={col.status} className="space-y-3" aria-labelledby={`col-${col.status}`}>
          <h2 id={`col-${col.status}`} className="text-lg font-semibold">{col.title} <span className="text-muted-foreground">({items.length})</span></h2>
          {!items.length && <p className="text-sm text-muted-foreground">Tidak ada.</p>}
          <ul className="space-y-3">{items.map((i) => <Card key={i.id} item={i} busy={busy.has(i.id)} run={run} />)}</ul>
        </section>
      })}
    </div>}
  </div>
}

/** Production queue for kitchen staff (their stations), supervisors, and company admins. */
export default function KitchenScreen() {
  return <OutletGate roles={['kitchen', 'supervisor']} denied="Hanya staf dapur, supervisor, dan admin perusahaan yang dapat membuka layar dapur.">
    {({ outletId }) => <Board outletId={outletId} />}
  </OutletGate>
}
