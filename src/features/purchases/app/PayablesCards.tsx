/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { StatCard } from '@/ui/StatCard'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { PayablesHome } from '../contract'

const daysLate = (due: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000)

/** The home page's payables: what we owe vendors, what is overdue, and the oldest overdue bills. Shows nothing when it cannot be loaded (purchases turned off, books not set up). */
export function PayablesCards() {
  const { format } = useMoney()
  const { data, isPending } = useQuery<PayablesHome | null>({ queryKey: ['/api/payables/summary'], retry: false })
  if (isPending) return <Skeleton className="h-32 w-full" />
  if (!data) return null

  return <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Hutang" value={format(data.total)} hint="Yang masih harus kita bayar ke pemasok" />
      <StatCard label="Belum dibayar" value={format(data.openBalance)} hint={`${data.openCount} tagihan`} />
      <StatCard label="Lewat jatuh tempo" value={<span className={data.overdueCount > 0 ? 'text-destructive' : undefined}>{format(data.overdueBalance)}</span>} hint={`${data.overdueCount} tagihan`} />
    </div>
    <Card>
      <CardHeader>
        <CardTitle>Tagihan jatuh tempo</CardTitle>
        <CardDescription>Tagihan yang sudah lewat jatuh tempo, yang paling lama dulu.</CardDescription>
      </CardHeader>
      <CardContent>
        {data.overdue.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada tagihan yang lewat jatuh tempo.</p> : <ul className="divide-y text-sm">
          {data.overdue.map((bill) => <li key={bill.id}>
            <Link to={`/app/bills?view=${bill.id}`} className="flex items-center justify-between gap-4 py-2 hover:text-primary">
              <span className="min-w-0"><span className="font-medium">{bill.number}</span> <span className="text-muted-foreground">{bill.contact_name}</span>
                <span className="block text-xs text-destructive">Jatuh tempo {formatDate(bill.due_date)}, terlambat {daysLate(bill.due_date, data.today)} hari</span></span>
              <span className="tabular-nums">{format(bill.balance)}</span>
            </Link>
          </li>)}
        </ul>}
        {data.overdueCount > data.overdue.length && <p className="pt-2 text-sm"><Link className="underline-offset-2 hover:underline" to="/app/bills?due=overdue">Lihat semua {data.overdueCount} tagihan</Link></p>}
      </CardContent>
    </Card>
  </div>
}
