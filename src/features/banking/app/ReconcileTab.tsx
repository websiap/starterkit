/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { AlertTriangle, ListChecks, Plus, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ReconciliationDetail, ReconciliationRow } from '../contract'
import { ReconcileForm } from './ReconcileForm'

/** The Rekonsiliasi tab of a cash or bank account: finished reconciliations (newest first) and "Rekonsiliasi baru". */
export function ReconcileTab({ account }: { account: Account }) {
  const { format } = useMoney()
  const { user } = useOutletContext<Workspace>()
  const { data, isPending, error } = useQuery<{ items: ReconciliationRow[] }>({ queryKey: [`/api/reconciliations?account=${account.id}`] })
  const [starting, setStarting] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const rows = data?.items ?? []
  const signed = (value: number) => (value < 0 ? `−${format(-value)}` : `+${format(value)}`)

  if (starting) return <ReconcileForm account={account} onClose={() => setStarting(false)} />
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">Mencocokkan saldo pembukuan dengan saldo akhir di mutasi bank, sampai tanggal tertentu.</p>
      {account.active && <Button onClick={() => setStarting(true)}><Plus />Rekonsiliasi baru</Button>}
    </div>
    {error ? <p className="text-sm text-destructive">{error.message}</p> : isPending ? <Skeleton className="h-32 w-full" />
      : rows.length === 0 ? <EmptyState icon={ListChecks} title="Belum ada rekonsiliasi" description="Centang transaksi yang muncul di mutasi bank sampai selisihnya nol, lalu selesaikan."
        action={account.active ? <Button onClick={() => setStarting(true)}><Plus />Rekonsiliasi baru</Button> : undefined} />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tanggal mutasi</TableHead>
            <TableHead className="text-right">Saldo akhir</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Dibersihkan</TableHead>
            <TableHead className="hidden text-right md:table-cell">Transaksi</TableHead>
            <TableHead className="w-0" />
          </TableRow></TableHeader>
          <TableBody>
            {rows.map((row) => <TableRow key={row.id} className="cursor-pointer" onClick={() => setViewing(row.id)}>
              <TableCell>
                <span className="whitespace-nowrap font-medium">{formatDate(row.statement_date)}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  {formatDate(row.done_at.slice(0, 10))}{row.done_by_name ? ` · ${row.done_by_name}` : ''}
                  {row.changed > 0 && <Badge variant="outline" className="border-amber-600 text-amber-700 dark:text-amber-400"><AlertTriangle />{row.changed} berubah</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{format(row.statement_balance)}</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{signed(row.cleared)}</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">{row.item_count}</TableCell>
              <TableCell><Button variant="ghost" size="sm" onClick={(event) => { event.stopPropagation(); setViewing(row.id) }}>Lihat</Button></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div>}
    <ReconciliationSheet id={viewing} admin={user.role === 'admin'} onClose={() => setViewing(null)} />
  </div>
}

/** One finished reconciliation with its items; an item whose source changed since shows what it posts now. The newest can be undone by an admin. */
function ReconciliationSheet({ id, admin, onClose }: { id: number | null; admin: boolean; onClose: () => void }) {
  const { format } = useMoney()
  const { data } = useQuery<ReconciliationDetail>({ queryKey: [`/api/reconciliations/${id}`], enabled: id !== null })
  const [undoing, setUndoing] = useState(false)
  const signed = (value: number) => (value < 0 ? `−${format(-value)}` : `+${format(value)}`)
  const detail = data && data.id === id ? data : null

  return <>
    <Sheet open={id !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="border-b">
          <SheetTitle>{detail ? `Rekonsiliasi ${formatDate(detail.statement_date)}` : 'Rekonsiliasi'}</SheetTitle>
          <SheetDescription>{detail ? `Saldo akhir ${format(detail.statement_balance)}, saldo sebelumnya ${format(detail.previous_balance)}, ${detail.item_count} transaksi (${signed(detail.cleared)}).` : 'Memuat…'}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {detail && detail.changed > 0 && <p className="flex items-start gap-2 rounded-md border border-amber-600/50 bg-amber-500/10 p-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />{detail.changed} transaksi berubah atau dihapus setelah direkonsiliasi, jadi saldo pembukuan tidak lagi sama dengan saldo mutasi ini.</p>}
          {!detail ? <Skeleton className="h-32 w-full" /> : <div className="rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Transaksi</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
            <TableBody>{detail.items.map((item) => {
              const link = sourceLink(item.source_type, item.source_id)
              const label = item.number ?? link.label
              return <TableRow key={`${item.source_type}:${item.source_id}`}>
                <TableCell className="whitespace-normal">
                  <span className="block text-sm">{link.href && !item.changed ? <Link className="underline-offset-2 hover:underline" to={link.href}>{label}</Link> : label}<span className="ml-2 text-xs text-muted-foreground">{formatDate(item.date)}</span></span>
                  {item.memo && <span className="block max-w-72 truncate text-xs text-muted-foreground">{item.memo}</span>}
                  {item.changed && <span className="block text-xs text-amber-700 dark:text-amber-400">{item.current_amount === 0 ? 'Sekarang tidak ada di akun ini (diubah atau dihapus)' : `Sekarang ${signed(item.current_amount)} di akun ini`}</span>}
                </TableCell>
                <TableCell className={`text-right tabular-nums ${item.changed ? 'text-amber-700 dark:text-amber-400' : ''}`}>{signed(item.amount)}</TableCell>
              </TableRow>
            })}</TableBody>
          </Table></div>}
        </div>
        {detail?.latest && admin && <div className="border-t p-4"><Button variant="outline" onClick={() => setUndoing(true)}><Undo2 />Batalkan rekonsiliasi ini</Button></div>}
      </SheetContent>
    </Sheet>
    <ConfirmDialog open={undoing} onOpenChange={setUndoing} destructive confirmLabel="Batalkan rekonsiliasi" title="Batalkan rekonsiliasi terbaru?"
      description="Transaksinya menjadi belum direkonsiliasi lagi. Pembukuan tidak berubah."
      onConfirm={async () => { await request(`/api/admin/banking/reconciliations/${id}`, 'DELETE'); toast.success('Rekonsiliasi dibatalkan.'); onClose() }} />
  </>
}

