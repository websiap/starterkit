/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Banknote, BellRing, Pencil, Plus, UserRound } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { ENROLLMENT_LABEL, discountText, gradeLabel, invoiceText, rupiah, type Enrollment, type EnrollmentFee, type EnrollmentStatus, type StudentCard as Card } from '../contract'
import { monthLabel, planText } from '../periods'
import { FeeDiscountDialog, currentDiscounts } from './Discounts'
import { StopDialog, canWaive } from './EndDialogs'
import { EnrollSheet } from './EnrollFields'
import { BigMoney } from './fields'
import { InvoiceBadge, InvoiceDrawer, useRemind } from './InvoiceDialogs'
import { STATUS_LABEL, STATUS_VARIANT, fullDate } from './labels'
import { useDefaults } from './me'
import { PaySheet, type PayTarget } from './PaySheet'
import { receiptUrl } from './receipts'
import { StudentForm } from './StudentForm'

const VARIANT: Record<EnrollmentStatus, 'default' | 'secondary' | 'outline'> = { aktif: 'default', selesai: 'secondary', berhenti: 'outline' }

/** The discounts of a fee now or later, and the button to give one. */
function FeeDiscounts({ fee, month, onDiscount }: { fee: EnrollmentFee; month: string; onDiscount?: () => void }) {
  const items = currentDiscounts(fee, month)
  if (!items.length && !onDiscount) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {items.map(item => <Badge key={item.id} variant="secondary" className="whitespace-normal">{item.name} {discountText(item)}{item.validFrom > month && `, mulai ${monthLabel(item.validFrom)}`}{item.validTo && `, sampai ${monthLabel(item.validTo)}`}</Badge>)}
      {onDiscount && <button type="button" className="min-h-6 text-primary underline underline-offset-2" onClick={onDiscount}>{items.length ? 'Atur diskon' : 'Beri diskon'}</button>}
    </div>
  )
}

function EnrollmentTile({ enrollment, month, canDiscount, onDiscount, onStop }: { enrollment: Enrollment; month: string; /** The central admin defined one that is active. */ canDiscount: boolean; onDiscount: (fee: EnrollmentFee) => void; onStop: () => void }) {
  const active = enrollment.status === 'aktif'
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="font-medium">{enrollment.programName}</h3><p className="text-xs text-muted-foreground">Mulai {fullDate(enrollment.startOn)}{enrollment.endOn && `, berakhir ${fullDate(enrollment.endOn)}`}</p></div>
        <Badge variant={VARIANT[enrollment.status]}>{ENROLLMENT_LABEL[enrollment.status]}</Badge>
      </div>
      <ul className="space-y-2">
        {enrollment.fees.map(fee => (
          <li key={fee.id} className="space-y-1">
            <div className="flex justify-between gap-4">
            <span>{fee.name}<span className="block text-xs text-muted-foreground">{fee.waived ? 'Sisa cicilan dihapus' : planText(fee)}</span></span>
            <span className="text-right whitespace-nowrap tabular-nums">{fee.amount === null ? <span className="text-amber-700">belum ada harga</span> : rupiah(fee.amount)}{fee.nextFrom && <span className="block text-xs text-muted-foreground">{rupiah(fee.nextAmount!)} mulai {monthLabel(fee.nextFrom)}</span>}</span>
            </div>
            {fee.planType !== 'one_time' && <FeeDiscounts fee={fee} month={month} onDiscount={active && fee.amount !== null && (canDiscount || fee.discounts.length > 0) ? () => onDiscount(fee) : undefined} />}
          </li>
        ))}
      </ul>
      {(active || canWaive(enrollment)) && <Button size="sm" variant="outline" onClick={onStop}>{active ? 'Akhiri' : 'Hapus sisa cicilan'}</Button>}
    </section>
  )
}

/** Invoices and payments together, newest first; on one day a payment is above the invoice it paid. */
function History({ card, view }: { card: Card; view: (id: number) => void }) {
  const today = useDefaults()?.today ?? ''
  const rows = [
    ...card.invoices.map(invoice => ({ key: `i${invoice.id}`, at: invoice.issuedOn, order: 0, id: invoice.id, node: (
      <button type="button" className="flex w-full items-start gap-3 p-3 text-left hover:bg-muted/50" onClick={() => view(invoice.id)}>
        <span className="min-w-0 flex-1"><span className="font-medium">Tagihan</span> <span className="font-mono text-xs text-muted-foreground">{invoice.number}</span>
          <span className="block">{invoiceText(invoice)}</span>
          <span className="block text-xs text-muted-foreground">terbit {fullDate(invoice.issuedOn)}, <span className={invoice.owed > 0 && invoice.dueOn < today ? 'text-destructive' : undefined}>jatuh tempo {fullDate(invoice.dueOn)}</span></span></span>
        <span className="flex flex-col items-end gap-1"><span className={invoice.status === 'batal' ? 'whitespace-nowrap tabular-nums text-muted-foreground line-through' : 'whitespace-nowrap tabular-nums'}>{rupiah(invoice.total)}</span><InvoiceBadge status={invoice.status} /></span>
      </button>
    ) })),
    ...card.payments.map(payment => ({ key: `p${payment.id}`, at: payment.paidOn, order: 1, id: payment.id, node: (
      <Link className="flex items-start gap-3 p-3 hover:bg-muted/50" to={receiptUrl(payment.id)}>
        <span className="min-w-0 flex-1"><span className="font-medium">Pembayaran</span> <span className="font-mono text-xs text-muted-foreground">{payment.number}</span>
          <span className="block text-xs text-muted-foreground">{fullDate(payment.paidOn)} · {payment.method}{payment.voided && ` · dibatalkan: ${payment.voidReason}`}</span></span>
        <span className={payment.voided ? 'whitespace-nowrap tabular-nums text-muted-foreground line-through' : 'whitespace-nowrap tabular-nums text-success'}>{rupiah(payment.amount)}</span>
      </Link>
    ) })),
  ].sort((a, b) => b.at.localeCompare(a.at) || b.order - a.order || b.id - a.id)
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Belum ada transaksi.</p>
  return <ul className="divide-y rounded-lg border text-sm">{rows.map(row => <li key={row.key}>{row.node}</li>)}</ul>
}

/** `Kartu siswa`: what a student takes part in, owes and paid. */
export default function StudentCard() {
  const { id } = useParams()
  const today = useDefaults()?.today ?? ''
  const remind = useRemind()
  const query = useQuery<Card>({ queryKey: [`/api/bimbel/students/${id}/card`] })
  const drawer = useViewParam('tagihan')
  const [paying, setPaying] = useState<PayTarget | null>(null)
  const [stopping, setStopping] = useState<Enrollment | null>(null)
  const [dialog, setDialog] = useState<'edit' | 'enroll' | { discount: number } | null>(null)
  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  const card = query.data
  if (!card) return <EmptyState icon={UserRound} title="Siswa tidak ditemukan" description={query.error?.message} />
  const { student } = card
  const open = card.invoices.filter(invoice => invoice.owed > 0)
  const late = open.filter(invoice => invoice.dueOn < today)
  const sum = (invoices: typeof open) => invoices.reduce((total, invoice) => total + invoice.owed, 0)
  const active = card.enrollments.filter(enrollment => enrollment.status === 'aktif')
  const close = () => setDialog(null)
  // From the card as it is now: ending a discount keeps the dialog open.
  const discounted = dialog && typeof dialog === 'object' ? card.enrollments.flatMap(enrollment => enrollment.fees.map(fee => ({ enrollment, fee }))).find(({ fee }) => fee.id === dialog.discount) : null
  return (
    <div className="space-y-6">
      <PageHeader back={{ to: '/app/siswa', label: 'Siswa' }} title={<span className="inline-flex flex-wrap items-center gap-2">{student.name}<Badge variant={STATUS_VARIANT[student.status]}>{STATUS_LABEL[student.status]}</Badge>{student.archived && <Badge variant="outline">Arsip</Badge>}</span>}
        description={`${gradeLabel(student.grade)} · ${student.branchName} · guru ${student.teacherName ?? 'belum ada'} · orang tua ${student.parentName}, ${student.parentPhone}`}
        actions={<>
          <Button variant="outline" onClick={() => setDialog('edit')}><Pencil />Ubah data</Button>
          {open.length > 0 && <Button variant="outline" onClick={() => remind({ studentName: student.name, parentPhone: student.parentPhone }, open)}><BellRing />Ingatkan</Button>}
          {open.length > 0 && <Button onClick={() => setPaying({ studentId: student.id, studentName: student.name, parentName: student.parentName })}><Banknote />Bayar</Button>}
        </>} />
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Belum dibayar" value={<BigMoney value={sum(open)} />} hint={`${open.length} tagihan`} />
        <StatCard label="Lewat jatuh tempo" value={<BigMoney value={sum(late)} className={late.length ? 'text-destructive' : undefined} />} hint={`${late.length} tagihan`} />
      </div>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Program</h2>{student.status === 'aktif' && !student.archived && <Button size="sm" variant="outline" onClick={() => setDialog('enroll')}><Plus />Daftarkan ke program</Button>}</div>
        {card.enrollments.length === 0 ? <p className="text-sm text-muted-foreground">Belum ikut program, jadi belum ada yang ditagih.</p> : <div className="grid items-start gap-3 md:grid-cols-2">{card.enrollments.map(enrollment => <EnrollmentTile key={enrollment.id} enrollment={enrollment} month={today.slice(0, 7)} canDiscount={card.discounts.length > 0} onDiscount={fee => setDialog({ discount: fee.id })} onStop={() => setStopping(enrollment)} />)}</div>}
      </section>
      <section className="space-y-3"><h2 className="font-semibold">Riwayat tagihan dan pembayaran</h2><History card={card} view={drawer.open} /></section>

      <InvoiceDrawer id={drawer.id} onClose={drawer.close} onPay={setPaying} />
      {paying && <PaySheet {...paying} onClose={() => setPaying(null)} />}
      {stopping && <StopDialog enrollment={stopping} onClose={() => setStopping(null)} />}
      {discounted && <FeeDiscountDialog studentName={student.name} enrollment={discounted.enrollment} fee={discounted.fee} options={card.discounts} onClose={close} />}
      {dialog === 'edit' && <StudentForm student={student} branchId={student.branchId} onClose={close} />}
      {dialog === 'enroll' && <EnrollSheet student={student} taken={active.map(enrollment => enrollment.programId)} billed={card.billed} onClose={close} />}
    </div>
  )
}
