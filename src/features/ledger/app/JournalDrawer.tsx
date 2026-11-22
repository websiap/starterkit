/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { useSiteTitle } from '@/ui/site'
import type { Journal } from '../contract'
import { printJournal } from './journal-print'
import { SourceEntries } from './SourceEntries'
import { formatDate, useMoney } from './ui'
import { useStacked } from './peek'

export const JournalStatus = ({ status }: { status: Journal['status'] }) =>
  status === 'posted' ? <Badge variant="secondary">Diposting</Badge> : <Badge variant="outline">Draf</Badge>

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One journal: header, lines, the entries it posted, and its actions (edit, duplicate, print, delete). */
export function JournalDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const business = useSiteTitle()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Journal>({ queryKey: [`/api/ledger/journals/${id}`], enabled: id !== null })
  const journal = data && data.id === id ? data : undefined
  const debit = journal?.lines.reduce((sum, line) => sum + line.debit, 0) ?? 0
  const credit = journal?.lines.reduce((sum, line) => sum + line.credit, 0) ?? 0

  function print() {
    try { if (journal) printJournal(journal, business, format, formatDate) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={journal?.number ?? ''} status={journal && <JournalStatus status={journal.status} />}
      subtitle={journal ? `${formatDate(journal.date)}${journal.reference ? ` · ${journal.reference}` : ''}` : undefined}
      actions={journal && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/journals/${journal.id}/edit`}><Pencil />Ubah</Link></Button>
        <Button size="sm" variant="outline" onClick={print}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${journal.number}`} actions={[{ label: 'Duplikat', icon: Copy, to: `/app/journals/new?from=${journal.id}` }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={journal ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-5">
          <DetailList>
            <DetailItem label="Total">{format(journal.total)} {journal.currency_code}</DetailItem>
            <DetailItem label="Referensi">{journal.reference || '—'}</DetailItem>
            <DetailItem label="Keterangan" wide>{journal.memo || '—'}</DetailItem>
            <DetailItem label="Dibuat">{stamp(journal.created_at, journal.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(journal.updated_at, journal.updated_by_name)}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow><TableHead>Akun</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead></TableRow></TableHeader>
            <TableBody>
              {journal.lines.map((line) => <TableRow key={line.line_no}>
                <TableCell className="min-w-40"><span className="font-mono text-xs text-muted-foreground">{line.account_code}</span> {line.account_name}
                  {line.memo && <p className="text-xs text-muted-foreground">{line.memo}</p>}</TableCell>
                <TableCell className="text-right tabular-nums">{line.debit ? format(line.debit) : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{line.credit ? format(line.credit) : ''}</TableCell>
              </TableRow>)}
            </TableBody>
            <TableFooter><TableRow>
              <TableCell>Total{debit !== credit && <span className="ml-2 text-destructive">selisih {format(Math.abs(debit - credit))}</span>}</TableCell>
              <TableCell className="text-right tabular-nums">{format(debit)}</TableCell><TableCell className="text-right tabular-nums">{format(credit)}</TableCell>
            </TableRow></TableFooter>
          </Table>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="journal" id={journal.id} draft={journal.status === 'draft'} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${journal?.number ?? ''}?`}
      description={journal?.status === 'posted' ? 'Entri jurnalnya ikut dihapus dan saldo akun berubah. Tindakan ini tidak bisa dibatalkan.' : 'Draf ini dihapus permanen.'}
      onConfirm={async () => { await request(`/api/ledger/journals/${journal!.id}`, 'DELETE'); toast.success(`${journal!.number} dihapus.`); onClose() }} />
  </>
}
