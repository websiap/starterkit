/** @jsxImportSource react */
import { toast } from 'sonner'
import { RotateCw } from 'lucide-react'
import type { CallbackDelivery } from '@/features/gb/callbacks/contract'
import type { Merchant } from '@/features/gb/merchants/contract'
import { MerchantFrame } from '@/features/gb/merchants/app/MerchantFrame'
import { dateTime, errorText } from '@/features/gb/merchants/app/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'
import { isLiveConnected } from '@/features/gb/live/app/live'

const FACETS: Facet[] = [
  { id: 'event', title: 'Event', options: ['invoice.paid', 'invoice.expired', 'test.ping'].map((value) => ({ value, label: value })) },
  { id: 'state', title: 'Status', options: [{ value: 'delivered', label: 'Terkirim' }, { value: 'pending', label: 'Akan dicoba lagi' }, { value: 'failed', label: 'Gagal' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

function state(delivery: CallbackDelivery) {
  if (delivery.delivered_at !== null) return <Badge>Terkirim</Badge>
  if (delivery.next_attempt_at === null) return <Badge variant="destructive">Gagal</Badge>
  return <Badge variant="outline">Dicoba lagi {dateTime.format(delivery.next_attempt_at)}</Badge>
}

const columns: Column<CallbackDelivery>[] = [
  { id: 'event', header: 'Event', cell: (delivery) => <div className="min-w-0"><p className="font-mono text-xs font-medium">{delivery.event}</p><p className="break-all font-mono text-xs text-muted-foreground sm:truncate">{delivery.invoice_id ?? delivery.delivery_id}</p></div> },
  { id: 'state', header: 'Status', cell: state },
  { id: 'attempts', header: 'Percobaan', sortable: true, cell: (delivery) => <span className="tabular-nums">{delivery.attempts}{delivery.last_status !== null && <span className="text-muted-foreground"> · HTTP {delivery.last_status || 'tanpa balasan'}</span>}</span> },
  { id: 'created_at', header: 'Dibuat', sortable: true, cell: (delivery) => <span className="text-muted-foreground">{dateTime.format(delivery.created_at)}</span> },
]

/** `/admin/merchants/:id/callbacks`: every delivery with its retries; a delivery that gave up can be sent again. */
export default function CallbackListRoute() {
  return <MerchantFrame>{(merchant) => <CallbackList merchant={merchant} />}</MerchantFrame>
}

function CallbackList({ merchant }: { merchant: Merchant }) {
  const table = useDataTable<CallbackDelivery>({
    endpoint: `/api/admin/merchants/${merchant.id}/callbacks`, facets: FACET_IDS, defaultSort: '-created_at',
    // Retries run on the server: live notices show them at once; without the socket, poll while one is queued.
    refresh: (page) => !isLiveConnected() && page?.items.some((delivery) => delivery.delivered_at === null && delivery.next_attempt_at !== null) ? 15_000 : 60_000,
  })
  async function retry(delivery: CallbackDelivery) {
    try { await request(`/api/admin/merchants/${merchant.id}/callbacks/${delivery.delivery_id}`, 'POST'); toast.success('Masuk antrean. Dikirim dalam beberapa detik.') }
    catch (error) { toast.error(errorText(error, 'Gagal mengantrekan ulang.')) }
  }
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Gagal kirim dicoba ulang 5 kali (1 menit, 5 menit, 30 menit, 2 jam, 12 jam) dengan <code>delivery_id</code> yang sama.</p>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(delivery) => delivery.delivery_id} searchPlaceholder="Cari ID tagihan…" empty="Belum ada callback." mobileCards
      actions={(delivery) => delivery.delivered_at === null && delivery.next_attempt_at === null
        ? <Button variant="ghost" size="sm" onClick={() => void retry(delivery)}><RotateCw />Kirim ulang</Button>
        : null} />
  </div>
}
