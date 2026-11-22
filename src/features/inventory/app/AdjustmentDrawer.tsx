/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { formatQuantity } from '@/features/ledger/document-format'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Adjustment } from '../contract'
import { useStacked } from '@/features/ledger/app/peek'

export const KindBadge = ({ kind }: { kind: Adjustment['kind'] }) => <Badge variant={kind === 'quantity' ? 'secondary' : 'outline'}>{kind === 'quantity' ? 'Jumlah' : 'Nilai'}</Badge>

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One adjustment: its lines with the value that moved, the journal it posted, and its actions (edit, delete). */
export function AdjustmentDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Adjustment>({ queryKey: [`/api/inventory/adjustments/${id}`], enabled: id !== null })
  const adjustment = data && data.id === id ? data : undefined
  const total = adjustment?.lines.reduce((sum, line) => sum + (line.value_moved ?? 0), 0) ?? 0

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={adjustment?.number ?? ''} status={adjustment && <KindBadge kind={adjustment.kind} />}
      subtitle={adjustment ? `${formatDate(adjustment.date)}${adjustment.reason ? ` · ${adjustment.reason}` : ''}` : undefined}
      actions={adjustment && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/stock-adjustments/${adjustment.id}/edit`}><Pencil />Ubah</Link></Button>
        <RowActions label={`Aksi untuk ${adjustment.number}`} actions={[]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={adjustment ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-5">
          <DetailList>
            <DetailItem label="Akun lawan">{adjustment.account_name}</DetailItem>
            <DetailItem label="Perubahan nilai">{`${total > 0 ? '+' : total < 0 ? '−' : ''}${format(Math.abs(total))}`}</DetailItem>
            <DetailItem label="Catatan" wide>{adjustment.memo || '—'}</DetailItem>
            <DetailItem label="Dibuat">{stamp(adjustment.created_at, adjustment.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(adjustment.updated_at, adjustment.updated_by_name)}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow><TableHead>Barang</TableHead><TableHead className="text-right">Jumlah</TableHead><TableHead className="text-right">Nilai</TableHead></TableRow></TableHeader>
            <TableBody>
              {adjustment.lines.map((line) => <TableRow key={line.line_no}>
                <TableCell className="min-w-40">{line.item_name}</TableCell>
                <TableCell className="text-right tabular-nums">{line.quantity_change === 0 ? '—' : `${line.quantity_change > 0 ? '+' : '−'}${formatQuantity(Math.abs(line.quantity_change))}${line.unit_name ? ` ${line.unit_name}` : ''}`}</TableCell>
                <TableCell className="text-right tabular-nums">{line.value_moved === null ? '—' : `${line.value_moved > 0 ? '+' : line.value_moved < 0 ? '−' : ''}${format(Math.abs(line.value_moved))}`}</TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="adjustment" id={adjustment.id} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${adjustment?.number ?? ''}?`}
      description="Stok dan entri jurnalnya dikembalikan seperti sebelum penyesuaian ini. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/inventory/adjustments/${adjustment!.id}`, 'DELETE'); toast.success(`${adjustment!.number} dihapus.`); onClose() }} />
  </>
}
