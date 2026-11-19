/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CheckCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { StatCard } from '@/ui/StatCard'
import { Field, formatDate, sourceLink, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ReconcilePlan, ReconciliationDetail, StatementSummary } from '../contract'

const keyOf = (item: { source_type: string; source_id: number }) => `${item.source_type}:${item.source_id}`

/**
 * A new reconciliation: the statement's date and closing balance, then the account's transactions up to that date to
 * tick (the ones already matched or categorized on the statement are ticked at the start). "Selesai" works at zero
 * difference: the closing balance less the previous one less what is ticked.
 */
export function ReconcileForm({ account, onClose }: { account: Account; onClose: () => void }) {
  const { decimals, format } = useMoney()
  const { data: books } = useBooksState()
  const summary = useQuery<StatementSummary>({ queryKey: [`/api/bank-statements/summary?account=${account.id}`] }).data
  const [date, setDate] = useState('')
  const [balance, setBalance] = useState<number | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // Start from the statement's last line when it has a balance, else today.
  useEffect(() => {
    if (date || !books || !summary) return
    setDate(summary.balance_date ?? books.today)
    if (summary.balance !== null) setBalance(summary.balance)
  }, [books, summary, date])

  const plan = useQuery<ReconcilePlan>({ queryKey: [`/api/reconciliations/plan?account=${account.id}&date=${loaded}`], enabled: loaded !== null, retry: false, gcTime: 0 })
  useEffect(() => { if (plan.data) setTicked(new Set(plan.data.items.filter((item) => item.matched).map(keyOf))) }, [plan.data])

  const items = plan.data?.items ?? []
  const previous = plan.data?.previous?.balance ?? 0
  const sum = items.filter((item) => ticked.has(keyOf(item))).reduce((total, item) => total + item.amount, 0)
  const difference = (balance ?? 0) - previous - sum
  const signed = (value: number) => (value < 0 ? `−${format(-value)}` : `+${format(value)}`)
  const toggle = (item: ReconcilePlan['items'][number], on: boolean) => setTicked((current) => { const next = new Set(current); if (on) next.add(keyOf(item)); else next.delete(keyOf(item)); return next })

  function load() {
    if (!date) return setProblem({ field: 'statementDate', message: 'Isi tanggal mutasi.' })
    if (balance === null) return setProblem({ field: 'statementBalance', message: 'Isi saldo akhir menurut mutasi.' })
    setProblem(null); setLoaded(date)
  }

  async function finish() {
    setBusy(true); setProblem(null)
    try {
      const { reconciliation } = await request<{ reconciliation: ReconciliationDetail }>('/api/reconciliations', 'POST', {
        accountId: account.id, statementDate: loaded, statementBalance: balance,
        items: items.filter((item) => ticked.has(keyOf(item))).map((item) => ({ sourceType: item.source_type, sourceId: item.source_id })),
      })
      toast.success(`Rekonsiliasi ${formatDate(reconciliation.statement_date)} selesai: ${reconciliation.item_count} transaksi.`)
      onClose()
    } catch (error) {
      setProblem({ field: error instanceof RequestError ? (error.data as { field?: string }).field : undefined, message: error instanceof Error ? error.message : 'Gagal menyelesaikan rekonsiliasi.' })
    } finally { setBusy(false) }
  }

  const loadError = plan.error instanceof Error ? plan.error.message : null
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
      <Field id="reconcile-date" label="Tanggal mutasi" error={problem?.field === 'statementDate' ? problem.message : undefined}>
        <Input id="reconcile-date" type="date" value={date} max={books?.today} className="w-44" onChange={(event) => { setDate(event.target.value); setLoaded(null) }} />
      </Field>
      <Field id="reconcile-balance" label="Saldo akhir menurut mutasi" error={problem?.field === 'statementBalance' ? problem.message : undefined}>
        <NumberInput id="reconcile-balance" value={balance} decimals={decimals} className="w-56" onChange={(value) => { setBalance(value); setLoaded(null) }} />
      </Field>
      <Button variant="secondary" onClick={load}>Tampilkan transaksi</Button>
      <Button variant="ghost" onClick={onClose}><X />Batal</Button>
    </div>
    {loadError && <p className="text-sm text-destructive">{loadError}</p>}
    {loaded !== null && !loadError && (plan.isPending ? <Skeleton className="h-40 w-full" /> : <>
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="Saldo sebelumnya" value={format(previous)} hint={plan.data?.previous ? `Rekonsiliasi ${formatDate(plan.data.previous.date)}` : 'Belum ada rekonsiliasi'} />
        <StatCard label="Saldo akhir mutasi" value={format(balance ?? 0)} hint={`Per ${formatDate(loaded)}`} />
        <StatCard label="Dipilih" value={signed(sum)} hint={`${ticked.size} dari ${items.length} transaksi`} />
        <StatCard label="Selisih" value={format(difference)} hint={difference === 0 ? 'Cocok, bisa diselesaikan' : 'Harus nol untuk menyelesaikan'} />
      </div>
      {problem && !['statementDate', 'statementBalance'].includes(problem.field ?? '') && <p className="text-sm text-destructive">{problem.message}</p>}
      {items.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Tidak ada transaksi yang belum direkonsiliasi sampai tanggal ini.</p> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setTicked(new Set(items.map(keyOf)))}><CheckCheck />Pilih semua</Button>
          <Button size="sm" variant="ghost" onClick={() => setTicked(new Set())}>Kosongkan</Button>
          <span className="text-xs text-muted-foreground">Yang sudah dicocokkan atau dikategorikan dari mutasi sudah tercentang.</span>
        </div>
        <div className="rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead className="w-8" /><TableHead>Transaksi</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
          <TableBody>{items.map((item) => {
            const link = sourceLink(item.source_type, item.source_id)
            const label = item.number ?? link.label
            return <TableRow key={keyOf(item)} className="cursor-pointer" onClick={() => toggle(item, !ticked.has(keyOf(item)))}>
              <TableCell><Checkbox checked={ticked.has(keyOf(item))} aria-label={`Pilih ${label}`} onClick={(event) => event.stopPropagation()} onCheckedChange={(value) => toggle(item, value === true)} /></TableCell>
              <TableCell className="whitespace-normal">
                <span className="block text-sm">{link.href ? <Link className="underline-offset-2 hover:underline" to={link.href} onClick={(event) => event.stopPropagation()}>{label}</Link> : label}<span className="ml-2 text-xs text-muted-foreground">{formatDate(item.date)}</span></span>
                <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{item.memo && <span className="max-w-64 truncate">{item.memo}</span>}{item.matched && <Badge variant="secondary">Ada di mutasi</Badge>}</span>
              </TableCell>
              <TableCell className={`text-right tabular-nums whitespace-nowrap ${item.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{signed(item.amount)}</TableCell>
            </TableRow>
          })}</TableBody>
        </Table></div>
      </>}
      <div className="flex justify-end"><Button disabled={busy || difference !== 0 || ticked.size === 0} onClick={() => void finish()}>Selesai</Button></div>
    </>)}
  </div>
}
