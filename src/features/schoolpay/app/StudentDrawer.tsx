/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ExternalLink, Wallet } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DetailItem, DetailList, type useViewParam } from '@/ui/DetailDrawer'
import { StatCard } from '@/ui/StatCard'
import { invoiceTotals, lineIsDue, rupiah, STUDENT_STATUS_LABEL, type StudentInvoices, type StudentSavings } from '../contract'
import { Money } from './labels'
import { ListDrawer } from './ListDrawer'
import { SavingsPanel } from './Savings'

/**
 * A student in the drawer of a list (`?view=<student id>`). At a glance (Siswa, the arrears report): what is due,
 * savings, class and guardian, what is still unpaid per invoice, and Bayar. With `ledger` (the savings report): the
 * savings history with deposits, withdrawals and slips, as on the student's Tabungan tab. The full page is one click away.
 */
export function StudentDrawer({ view, rows, today, ledger = false }: { view: ReturnType<typeof useViewParam>; rows: { id: number }[]; today: string; ledger?: boolean }) {
  const id = view.id
  const query = useQuery<StudentInvoices>({ queryKey: [`/api/schoolpay/students/${id}/invoices`], enabled: id !== null && !ledger })
  const savings = useQuery<StudentSavings>({ queryKey: [`/api/schoolpay/students/${id}/savings`], enabled: id !== null })
  const data = query.data
  const student = ledger ? savings.data?.student : data?.student
  const totals = data ? invoiceTotals(data.invoices, today) : null
  const unpaid = (data?.invoices ?? []).filter(invoice => !invoice.cancelled && invoice.remaining > 0)
  return (
    <ListDrawer view={view} rows={rows} wide={ledger} loading={ledger ? savings.isLoading : query.isLoading} error={(ledger ? savings.error : query.error)?.message}
      title={student?.name}
      status={student && student.status !== 'aktif' && <Badge variant="secondary">{STUDENT_STATUS_LABEL[student.status]}</Badge>}
      subtitle={student && <>NIS {student.nis} · {student.className ?? 'tanpa kelas'}{student.archived ? ' · diarsipkan' : ''}</>}
      actions={student && <>
        {!ledger && <Button size="sm" asChild><Link to={`/app/kasir?siswa=${student.id}`}><Wallet />Bayar</Link></Button>}
        <Button size="sm" variant="outline" asChild><Link to={`/app/siswa/${student.id}${ledger ? '/tabungan' : ''}`}><ExternalLink />Buka halaman siswa</Link></Button>
      </>}>
      {ledger && student && <SavingsPanel key={student.id} studentId={student.id} />}
      {!ledger && student && totals && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Tunggakan" value={rupiah(totals.arrears)} hint={totals.arrears > 0 ? 'jatuh tempo sampai bulan ini' : 'lunas sampai bulan ini'} />
            <StatCard label="Tabungan" value={savings.data ? rupiah(savings.data.balance) : '…'} hint="saldo sekarang" />
          </div>
          {totals.overpaid > 0 && <p className="rounded-md border border-amber-300 p-3 text-sm dark:border-amber-800">Lebih bayar <Money value={totals.overpaid} className="font-medium" />. Atur lewat tombol Bayar.</p>}
          <DetailList>
            <DetailItem label="Wali">{student.guardianName || student.guardianPhone ? <>{student.guardianName || '–'}{student.guardianPhone && <div className="text-xs text-muted-foreground">{student.guardianPhone}</div>}</> : null}</DetailItem>
            <DetailItem label="Sisa tagihan">{rupiah(totals.remaining)}<div className="text-xs text-muted-foreground">termasuk bulan yang belum jatuh tempo</div></DetailItem>
          </DetailList>
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Belum lunas</h3>
            {unpaid.length === 0 ? <p className="text-sm text-muted-foreground">Semua tagihan sudah lunas.</p> : (
              <ul className="divide-y rounded-md border">
                {unpaid.map(invoice => {
                  const open = invoice.lines.filter(line => line.remaining > 0)
                  const due = open.filter(line => lineIsDue({ month: line.month, yearName: invoice.yearName }, today))
                  const later = open.length - due.length
                  return (
                    <li key={invoice.id} className="space-y-0.5 p-3 text-sm">
                      <div className="flex justify-between gap-3"><span className="font-medium">{invoice.typeName} <span className="font-normal text-muted-foreground">{invoice.yearName}</span></span><Money value={invoice.remaining} /></div>
                      {invoice.kind === 'monthly' && <p className="text-xs text-muted-foreground">
                        {due.length > 0 && <>Jatuh tempo: {due.map(line => line.label).join(', ')}</>}
                        {due.length > 0 && later > 0 && ' · '}
                        {later > 0 && `${later} bulan belum jatuh tempo`}
                      </p>}
                      {invoice.kind === 'once' && invoice.paid > 0 && <p className="text-xs text-muted-foreground">Sudah dicicil <Money value={invoice.paid} /> dari <Money value={invoice.tariff} /></p>}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </ListDrawer>
  )
}
