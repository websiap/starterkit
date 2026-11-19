/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { List } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { AccountEntriesTab } from '@/features/ledger/app/AccountDrawer'
import { useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { BankAccountCard } from '../contract'
import { NewTransactionMenu, useNewTransaction } from './new-transaction'
import { ReconcileTab } from './ReconcileTab'
import { StatementTab } from './StatementTab'
import { TransactionSheet } from './TransactionSheet'

/** /app/banking/:id: one cash or bank account, its balance, its entries, and its pasted statement (`?tab=statement`). */
export default function BankAccountPage() {
  const { id } = useParams()
  const accountId = /^\d+$/.test(id ?? '') ? Number(id) : null
  const { format } = useMoney()
  const creating = useNewTransaction()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'statement' ? 'statement' : params.get('tab') === 'reconcile' ? 'reconcile' : 'entries'
  const { data: account, isPending, error } = useQuery<Account>({ queryKey: [`/api/ledger/accounts/${accountId}`], enabled: accountId !== null, retry: false })
  const card = useQuery<{ items: BankAccountCard[] }>({ queryKey: ['/api/banking/accounts'] }).data?.items.find((candidate) => candidate.id === accountId)
  if (accountId === null || (error && !account) || (account && account.type !== 'cash' && account.type !== 'bank')) return <Missing />
  if (isPending || !account) return <Skeleton className="h-64 w-full" />

  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/banking', label: 'Kas & Bank' }}
      title={<span className="flex flex-wrap items-center gap-2">{account.name}<Badge variant="secondary">{account.type === 'cash' ? 'Kas' : 'Bank'}</Badge>{!account.active && <Badge variant="outline">Nonaktif</Badge>}</span>}
      description={<span><span className="font-mono">{account.code}</span> · Saldo di pembukuan <strong className="tabular-nums text-foreground">{format(account.balance)}</strong></span>}
      actions={<>
        <Button variant="outline" asChild><Link to={`/app/banking/transactions?account=${account.id}`}><List />Transaksi kas & bank</Link></Button>
        {account.active && <NewTransactionMenu onPick={creating.open} />}
      </>} />
    <Tabs value={tab} onValueChange={(next) => setParams((current) => { const copy = new URLSearchParams(current); if (next === 'entries') copy.delete('tab'); else copy.set('tab', next); return copy })}>
      <TabsList>
        <TabsTrigger value="entries">Transaksi</TabsTrigger>
        <TabsTrigger value="statement">Mutasi bank{card?.new_lines ? <Badge className="ml-1 h-5 px-1.5">{card.new_lines}</Badge> : null}</TabsTrigger>
        <TabsTrigger value="reconcile">Rekonsiliasi</TabsTrigger>
      </TabsList>
      <TabsContent value="entries" className="pt-2"><AccountEntriesTab account={account} /></TabsContent>
      <TabsContent value="statement" className="pt-2"><StatementTab account={account} /></TabsContent>
      <TabsContent value="reconcile" className="pt-2"><ReconcileTab account={account} /></TabsContent>
    </Tabs>
    <TransactionSheet kind={creating.kind ?? 'money_in'} accountId={account.id} open={creating.kind !== null} onClose={creating.close} />
  </div>
}
