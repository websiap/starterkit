/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import { KIND_LABELS, isIncoming, type BankTransaction } from '../contract'
import { printTransaction } from './transaction-print'
import { TransactionSheet } from './TransactionSheet'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One cash or bank transaction: what moved, between which accounts, and the entries it posted; edit opens the sheet. */
export function TransactionDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<BankTransaction>({ queryKey: [`/api/bank-transactions/${id}`], enabled: id !== null })
  const transaction = data && data.id === id ? data : undefined
  const transfer = transaction?.kind === 'transfer'

  async function print() {
    try { if (transaction) await printTransaction(queryClient, transaction, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={transaction?.number ?? ''} subtitle={transaction ? `${KIND_LABELS[transaction.kind]} · ${formatDate(transaction.date)}` : undefined}
      actions={transaction && <>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil />Ubah</Button>
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${transaction.number}`} actions={[]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={transaction ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{transfer ? 'Dipindahkan' : isIncoming(transaction.kind) ? 'Diterima' : 'Dibayar'}</p>
              <Badge variant="secondary">{KIND_LABELS[transaction.kind]}</Badge>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{format(transaction.amount)}</p>
            <p className="text-xs text-muted-foreground">{transfer ? `dari ${transaction.account_name} ke ${transaction.counter_account_name}`
              : `${isIncoming(transaction.kind) ? 'ke' : 'dari'} ${transaction.account_name}`}</p>
          </div>
          <DetailList>
            {!transfer && <DetailItem label="Akun lawan">{transaction.counter_account_name}</DetailItem>}
            {!transfer && <DetailItem label="Kontak">{transaction.contact_name ?? '—'}</DetailItem>}
            <DetailItem label="Tanggal">{formatDate(transaction.date)}</DetailItem>
            <DetailItem label="Referensi">{transaction.reference || '—'}</DetailItem>
            <DetailItem label="Keterangan" wide><span className="whitespace-pre-line">{transaction.memo || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(transaction.created_at, transaction.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(transaction.updated_at, transaction.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="bank_transaction" id={transaction.id} /> },
      ] : undefined} />
    {transaction && <TransactionSheet kind={transaction.kind} transaction={transaction} open={editing} onClose={() => setEditing(false)} />}
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${transaction?.number ?? ''}?`}
      description="Entri jurnalnya ikut dihapus dan saldo kas atau banknya kembali. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => {
        await request(`/api/bank-transactions/${transaction!.id}`, 'DELETE')
        toast.success(`${transaction!.number} dihapus.`); onClose()
      }} />
  </>
}
