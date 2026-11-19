/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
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
import { NewTransactionMenu, useNewTransaction } from './new-transaction'
import { TransactionSheet } from './TransactionSheet'

/** /app/banking/:id: one cash or bank account, its balance and its entries (later: the pasted statement and reconciliation). */
export default function BankAccountPage() {
  const { id } = useParams()
  const accountId = /^\d+$/.test(id ?? '') ? Number(id) : null
  const { format } = useMoney()
  const creating = useNewTransaction()
  const { data: account, isPending, error } = useQuery<Account>({ queryKey: [`/api/ledger/accounts/${accountId}`], enabled: accountId !== null, retry: false })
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
    <Tabs defaultValue="entries">
      <TabsList><TabsTrigger value="entries">Transaksi</TabsTrigger></TabsList>
      <TabsContent value="entries" className="pt-2"><AccountEntriesTab account={account} /></TabsContent>
    </Tabs>
    <TransactionSheet kind={creating.kind ?? 'money_in'} accountId={account.id} open={creating.kind !== null} onClose={creating.close} />
  </div>
}
