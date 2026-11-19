/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { useMoney } from '@/features/ledger/app/ui'
import type { BankAccountCard } from '../contract'

/** The home page's cash and bank: the total and each account's balance. Shows nothing when it cannot be loaded or there is no such account. */
export function BankingCards() {
  const { format } = useMoney()
  const { data, isPending } = useQuery<{ items: BankAccountCard[] }>({ queryKey: ['/api/banking/accounts'], retry: false })
  if (isPending) return <Skeleton className="h-32 w-full" />
  const accounts = (data?.items ?? []).filter((account) => account.active || account.balance !== 0)
  if (accounts.length === 0) return null
  const total = accounts.reduce((sum, account) => sum + account.balance, 0)
  const pending = accounts.reduce((sum, account) => sum + account.new_lines, 0)

  return <Card>
    <CardHeader>
      <CardTitle><Link to="/app/banking" className="hover:text-primary hover:underline">Kas & bank</Link></CardTitle>
      <CardDescription>Saldo di pembukuan hari ini: <strong className="tabular-nums text-foreground">{format(total)}</strong></CardDescription>
      {pending > 0 && <p className="text-sm"><Link to="/app/banking" className="font-medium text-primary underline-offset-2 hover:underline">{pending} mutasi bank belum diproses</Link></p>}
    </CardHeader>
    <CardContent>
      <ul className="divide-y text-sm">
        {accounts.map((account) => <li key={account.id}>
          <Link to={`/app/banking/${account.id}`} className="flex items-center justify-between gap-4 py-2 hover:text-primary">
            <span className="min-w-0 truncate">{account.name} <span className="font-mono text-xs text-muted-foreground">{account.code}</span>{account.new_lines > 0 && <span className="ml-2 text-xs text-primary">{account.new_lines} baru</span>}</span>
            <span className={`tabular-nums ${account.balance < 0 ? 'text-destructive' : ''}`}>{format(account.balance)}</span>
          </Link>
        </li>)}
      </ul>
    </CardContent>
  </Card>
}
