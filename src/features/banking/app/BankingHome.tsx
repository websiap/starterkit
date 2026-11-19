/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, ClipboardPaste, Landmark, List, Wand2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { BankAccountCard, TransactionKind } from '../contract'
import { NewTransactionMenu, useNewTransaction } from './new-transaction'
import { TransactionSheet } from './TransactionSheet'

/** /app/banking: a card per cash and bank account with its balance and quick actions; `?new=<kind>&account=<id>` opens a form. */
export default function BankingHome() {
  const { format } = useMoney()
  const { data, isPending, error } = useQuery<{ items: BankAccountCard[] }>({ queryKey: ['/api/banking/accounts'] })
  const creating = useNewTransaction()
  const [params, setParams] = useSearchParams()
  const accountId = Number(params.get('account')) || undefined
  const start = (kind: TransactionKind, account?: number) => setParams((current) => {
    const copy = new URLSearchParams(current)
    copy.set('new', kind)
    if (account) copy.set('account', String(account)); else copy.delete('account')
    return copy
  })
  const close = () => setParams((current) => { const copy = new URLSearchParams(current); copy.delete('new'); copy.delete('account'); return copy })
  // Inactive accounts are shown only while they still hold money.
  const shown = (data?.items ?? []).filter((account) => account.active || account.balance !== 0)
  const total = shown.reduce((sum, account) => sum + account.balance, 0)

  return <div className="space-y-6">
    <PageHeader title="Kas & Bank" description="Saldo setiap akun kas dan bank, dan uang yang keluar masuk di luar penjualan dan pembelian."
      actions={<>
        <Button variant="outline" asChild><Link to="/app/banking/rules"><Wand2 />Aturan bank</Link></Button>
        <Button variant="outline" asChild><Link to="/app/banking/transactions"><List />Semua transaksi</Link></Button>
        <NewTransactionMenu onPick={(kind) => start(kind)} />
      </>} />
    {error ? <p className="text-sm text-destructive">{error.message}</p> : isPending ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
      : shown.length === 0 ? <EmptyState icon={Landmark} title="Belum ada akun kas atau bank" description="Tambahkan akun bertipe Kas atau Bank di daftar akun."
        action={<Button asChild><Link to="/app/accounts?new=1">Tambah akun</Link></Button>} />
      : <>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Total kas & bank" value={format(total)} hint={`${shown.length} akun`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((account) => <Card key={account.id} className={account.active ? undefined : 'opacity-70'}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="min-w-0"><Link to={`/app/banking/${account.id}`} className="block truncate hover:text-primary hover:underline">{account.name}</Link></CardTitle>
                <Badge variant="secondary" className="shrink-0">{account.type === 'cash' ? <Banknote /> : <Landmark />}{account.type === 'cash' ? 'Kas' : 'Bank'}</Badge>
              </div>
              <CardDescription className="font-mono">{account.code}{account.active ? '' : ' · nonaktif'}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Saldo di pembukuan</p>
              <p className={`text-2xl font-semibold tabular-nums ${account.balance < 0 ? 'text-destructive' : ''}`}>{format(account.balance)}</p>
              {account.statement_balance !== null && <p className="mt-1 text-xs text-muted-foreground">Menurut mutasi {formatDate(account.statement_date!)}: <span className="tabular-nums">{format(account.statement_balance)}</span></p>}
              {account.new_lines > 0 && <Link to={`/app/banking/${account.id}?tab=statement&status=new`} className="mt-1 block text-xs font-medium text-primary underline-offset-2 hover:underline">{account.new_lines} mutasi belum diproses</Link>}
            </CardContent>
            {account.active && <CardFooter className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => start('money_in', account.id)}><ArrowDownLeft />Masuk</Button>
              <Button size="sm" variant="outline" onClick={() => start('money_out', account.id)}><ArrowUpRight />Keluar</Button>
              <Button size="sm" variant="outline" onClick={() => start('transfer', account.id)}><ArrowLeftRight />Transfer</Button>
              <Button size="sm" variant="outline" asChild><Link to={`/app/banking/${account.id}?tab=statement`}><ClipboardPaste />Mutasi</Link></Button>
            </CardFooter>}
          </Card>)}
        </div>
      </>}
    <TransactionSheet kind={creating.kind ?? 'money_in'} accountId={accountId} open={creating.kind !== null} onClose={close} />
  </div>
}
