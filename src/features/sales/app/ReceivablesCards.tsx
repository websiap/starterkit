/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { StatCard } from '@/ui/StatCard'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { ReceivablesHome } from '../contract'

const daysLate = (due: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000)

/** The home page's receivables: what customers owe, what is overdue, and the oldest overdue invoices. Shows nothing when it cannot be loaded (sales turned off, books not set up). */
export function ReceivablesCards() {
  const { format } = useMoney()
  const { data, isPending } = useQuery<ReceivablesHome | null>({ queryKey: ['/api/receivables/summary'], retry: false })
  if (isPending) return <Skeleton className="h-32 w-full" />
  if (!data) return null

  return <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Piutang" value={format(data.total)} hint="Yang masih harus dibayar pelanggan" />
      <StatCard label="Belum dibayar" value={format(data.openBalance)} hint={`${data.openCount} faktur`} />
      <StatCard label="Lewat jatuh tempo" value={<span className={data.overdueCount > 0 ? 'text-destructive' : undefined}>{format(data.overdueBalance)}</span>} hint={`${data.overdueCount} faktur`} />
    </div>
    <Card>
      <CardHeader>
        <CardTitle>Faktur jatuh tempo</CardTitle>
        <CardDescription>Faktur yang sudah lewat jatuh tempo, yang paling lama dulu.</CardDescription>
      </CardHeader>
      <CardContent>
        {data.overdue.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada faktur yang lewat jatuh tempo.</p> : <ul className="divide-y text-sm">
          {data.overdue.map((invoice) => <li key={invoice.id}>
            <Link to={`/app/invoices?view=${invoice.id}`} className="flex items-center justify-between gap-4 py-2 hover:text-primary">
              <span className="min-w-0"><span className="font-medium">{invoice.number}</span> <span className="text-muted-foreground">{invoice.contact_name}</span>
                <span className="block text-xs text-destructive">Jatuh tempo {formatDate(invoice.due_date)}, terlambat {daysLate(invoice.due_date, data.today)} hari</span></span>
              <span className="tabular-nums">{format(invoice.balance)}</span>
            </Link>
          </li>)}
        </ul>}
        {data.overdueCount > data.overdue.length && <p className="pt-2 text-sm"><Link className="underline-offset-2 hover:underline" to="/app/invoices?due=overdue">Lihat semua {data.overdueCount} faktur</Link></p>}
      </CardContent>
    </Card>
  </div>
}
