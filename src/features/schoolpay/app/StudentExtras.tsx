/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import type { ListPage } from '@/features/list/contract'
import { PiggyBank, Wallet } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { Student, StudentSavings, TransactionRow } from '../contract'
import { Money } from './labels'

/** On the student page: links to the cashier and savings, and the student's payments. */
export function StudentExtras({ student }: { student: Student }) {
  const savings = useQuery<StudentSavings>({ queryKey: [`/api/schoolpay/students/${student.id}/savings`] })
  const payments = useQuery<ListPage<TransactionRow>>({ queryKey: [`/api/schoolpay/payments?siswa=${student.id}&size=20`] })
  const rows = payments.data?.items ?? []
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link to={`/app/kasir?siswa=${student.id}`}><Wallet />Bayar</Link></Button>
        <Button variant="outline" asChild><Link to={`/app/tabungan?siswa=${student.id}`}><PiggyBank />Tabungan{savings.data ? <> · <Money value={savings.data.balance} /></> : null}</Link></Button>
      </div>
      {rows.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Pembayaran{payments.data!.total > rows.length ? ` (${rows.length} terakhir dari ${payments.data!.total})` : ''}</h2>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4 sm:pl-6">Nomor</TableHead><TableHead className="hidden sm:table-cell">Tanggal</TableHead><TableHead className="hidden sm:table-cell">Metode</TableHead><TableHead className="pr-4 text-right sm:pr-6">Total</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map(row => (
                  <TableRow key={row.id} className={row.voided ? 'text-muted-foreground' : undefined}>
                    <TableCell className="pl-4 sm:pl-6"><Link className="font-medium underline-offset-4 hover:underline" to={`/app/kuitansi/${row.id}`}>{row.number}</Link>{row.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}<div className="text-xs text-muted-foreground sm:hidden">{row.date} · {row.methodName}</div></TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">{row.date}</TableCell>
                    <TableCell className="hidden sm:table-cell">{row.methodName}</TableCell>
                    <TableCell className="pr-4 text-right sm:pr-6"><Money value={row.total} className={row.voided ? 'line-through' : undefined} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      )}
    </>
  )
}
