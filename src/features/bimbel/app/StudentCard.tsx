/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Banknote, Pause, Pencil, Play, Plus, UserRound } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { ENROLLMENT_LABEL, LESSON_LABEL, balanceIn, clock, discountText, gradeLabel, invoiceText, openPauseOf, rupiah, type BalanceEntry, type CardLesson, type Enrollment, type EnrollmentFee, type EnrollmentStatus, type LessonStatus, type StudentCard as Card } from '../contract'
import { monthLabel, planText } from '../periods'
import { BalanceStat, Ledger, RefundDialog, UndoDialog, UseBalanceDialog } from './Balance'
import { useBranch } from './branch'
import { FeeDiscountDialog, currentDiscounts } from './Discounts'
import { StopDialog, canWaive } from './EndDialogs'
import { EnrollSheet } from './EnrollFields'
import { BigMoney } from './fields'
import { useSendBill } from './SendBill'
import { InvoiceBadge, InvoiceDrawer, WaitingBadge } from './InvoiceDialogs'
import { STATUS_LABEL, STATUS_VARIANT, fullDate } from './labels'
import { useDefaults } from './me'
import { PauseDialog, ResumeDialog } from './Pauses'
import { PaySheet, type PayTarget } from './PaySheet'
import { PackBox, Refill, SettleDebtDialog, refillLabel } from './Packages'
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

function EnrollmentTile({ enrollment, today, canDiscount, onDiscount, onStop, onPause, onResume, onRefill, onDebt }: { enrollment: Enrollment; today: string; /** The central admin defined one that is active. */ canDiscount: boolean; onDiscount: (fee: EnrollmentFee) => void; onStop: () => void; /** Not given while the student is not active. */ onPause?: () => void; onResume?: () => void; onRefill: () => void; /** Not given while the student is archived. */ onDebt?: () => void }) {
  const active = enrollment.status === 'aktif'
  const pause = openPauseOf(enrollment)
  const past = enrollment.pauses.filter(item => item.toOn !== null)
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="font-medium">{enrollment.programName}</h3><p className="text-xs text-muted-foreground">Mulai {fullDate(enrollment.startOn)}{enrollment.endOn && `, berakhir ${fullDate(enrollment.endOn)}`}{pause && `. Cuti ${pause.fromOn > today ? 'mulai' : 'sejak'} ${fullDate(pause.fromOn)}`}{past.length > 0 && `. Pernah cuti ${past.map(item => `${fullDate(item.fromOn)} – ${fullDate(item.toOn!)}`).join('; ')}`}</p></div>
        <Badge variant={pause ? 'secondary' : VARIANT[enrollment.status]}>{pause ? 'Cuti' : ENROLLMENT_LABEL[enrollment.status]}</Badge>
      </div>
      {enrollment.pack && <PackBox enrollment={{ ...enrollment, pack: enrollment.pack }} action={enrollment.pack.refill ? <Button size="sm" variant="outline" onClick={onRefill}>{enrollment.pack.unpaid ? <Banknote /> : <Plus />}{refillLabel(enrollment.pack)}</Button>
        : !active && enrollment.pack.debt > 0 && onDebt && <Button size="sm" variant="outline" onClick={onDebt}>Selesaikan hutang</Button>} />}
      {enrollment.openVisits !== null && (active || enrollment.openVisits > 0) && <div className="flex items-center justify-between gap-4 rounded-lg bg-muted/60 p-3"><span>Kunjungan belum ditagih<span className="block text-xs text-muted-foreground">Ditagih setelah bulannya selesai.</span></span><span className="text-lg font-semibold tabular-nums">{enrollment.openVisits}</span></div>}
      <ul className="space-y-2">
        {enrollment.fees.map(fee => (
          <li key={fee.id} className="space-y-1">
            <div className="flex justify-between gap-4">
            <span>{fee.name}<span className="block text-xs text-muted-foreground">{fee.waived ? 'Sisa cicilan dihapus' : planText(fee)}</span></span>
            <span className="text-right whitespace-nowrap tabular-nums">{fee.amount === null ? <span className="text-amber-700">belum ada harga</span> : rupiah(fee.amount)}{fee.planType === 'usage' && <span className="block text-xs text-muted-foreground">per kunjungan</span>}{fee.nextFrom && <span className="block text-xs text-muted-foreground">{rupiah(fee.nextAmount!)} mulai {monthLabel(fee.nextFrom)}</span>}</span>
            </div>
            {fee.planType !== 'one_time' && <FeeDiscounts fee={fee} month={today.slice(0, 7)} onDiscount={active && fee.amount !== null && (canDiscount || fee.discounts.length > 0) ? () => onDiscount(fee) : undefined} />}
          </li>
        ))}
      </ul>
      {(active || canWaive(enrollment)) && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onStop}>{active ? 'Akhiri' : 'Hapus sisa cicilan'}</Button>
          {active && (pause ? onResume && <Button size="sm" variant="outline" onClick={onResume}><Play />Lanjutkan program</Button> : onPause && <Button size="sm" variant="ghost" onClick={onPause}><Pause />Cutikan program ini</Button>)}
        </div>
      )}
    </section>
  )
}

const LESSON_TONE: Record<LessonStatus, string> = { hadir: 'border-success/50 text-success', izin: 'border-warning/50 text-warning', alpa: 'border-destructive/50 text-destructive' }

/** What pays for a lesson. */
function Cover({ lesson, view }: { lesson: CardLesson; view: (id: number) => void }) {
  if (lesson.effect === 'paket') return lesson.cover
  if (lesson.effect === 'hutang') return <span className="font-medium text-destructive">Hutang</span>
  if (lesson.effect === 'ditagih') return <button type="button" className="min-h-6 text-left text-primary underline underline-offset-2" onClick={() => view(lesson.invoiceId!)}>Sudah ditagih</button>
  return lesson.effect === 'kunjungan' ? 'Belum ditagih' : '—'
}

function Lessons({ lessons, view }: { lessons: CardLesson[]; view: (id: number) => void }) {
  return (
    <div className="isolate max-h-96 overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
      <TableHeader className="sticky top-0 z-10 bg-background"><TableRow><TableHead>Tanggal</TableHead><TableHead>Kehadiran</TableHead><TableHead>Ditutup oleh</TableHead></TableRow></TableHeader>
      <TableBody>{lessons.map(lesson => (
        <TableRow key={lesson.id} className="align-top">
          <TableCell className="min-w-22 whitespace-normal tabular-nums">{fullDate(lesson.date)}<span className="block text-xs text-muted-foreground">{clock(lesson.startMin)}</span></TableCell>
          <TableCell className="whitespace-normal"><Badge variant="outline" className={LESSON_TONE[lesson.status]}>{LESSON_LABEL[lesson.status]}</Badge><span className="mt-1 block text-xs text-muted-foreground">{lesson.programName}{lesson.note && <span className="block wrap-anywhere italic">“{lesson.note}”</span>}</span></TableCell>
          <TableCell className="whitespace-normal"><Cover lesson={lesson} view={view} /></TableCell>
        </TableRow>
      ))}</TableBody>
    </Table></div>
  )
}

/** A transfer that waits or was rejected: it has no receipt to open. */
const Unreceived = ({ payment }: { payment: Card['payments'][number] }) => (
  <div className="flex items-start gap-3 p-3">
    <span className="min-w-0 flex-1"><span className="font-medium">Pembayaran</span><span className="block text-xs text-muted-foreground">{fullDate(payment.paidOn)} · {payment.method}{payment.rejectReason && ` · alasan: ${payment.rejectReason}`}</span></span>
    <span className="flex flex-col items-end gap-1 text-muted-foreground"><span className={payment.status === 'ditolak' ? 'whitespace-nowrap tabular-nums line-through' : 'whitespace-nowrap tabular-nums'}>{rupiah(payment.amount)}</span>
      {payment.status === 'ditolak' ? <Badge variant="outline" className="border-destructive/50 text-destructive">Ditolak</Badge> : <Badge variant="outline" className="border-warning/50 text-warning">Menunggu verifikasi</Badge>}</span>
  </div>
)

/** Invoices, credit notes and payments together, newest first; on one day a payment is above the invoice it paid. */
function History({ card, view }: { card: Card; view: (id: number) => void }) {
  const today = useDefaults()?.today ?? ''
  const rows = [
    ...card.invoices.map(invoice => ({ key: `i${invoice.id}`, at: invoice.issuedOn, order: 0, id: invoice.id, node: (
      <button type="button" className="flex w-full items-start gap-3 p-3 text-left hover:bg-muted/50" onClick={() => view(invoice.id)}>
        <span className="min-w-0 flex-1"><span className="font-medium">Tagihan</span> <span className="font-mono text-xs text-muted-foreground">{invoice.number}</span>
          <span className="block">{invoiceText(invoice)}</span>
          <span className="block text-xs text-muted-foreground">terbit {fullDate(invoice.issuedOn)}, <span className={invoice.owed > 0 && invoice.dueOn < today ? 'text-destructive' : undefined}>jatuh tempo {fullDate(invoice.dueOn)}</span></span></span>
        <span className="flex flex-col items-end gap-1"><span className={invoice.status === 'batal' ? 'whitespace-nowrap tabular-nums text-muted-foreground line-through' : 'whitespace-nowrap tabular-nums'}>{rupiah(invoice.total)}</span><InvoiceBadge status={invoice.status} />{invoice.waiting && <WaitingBadge />}</span>
      </button>
    ) })),
    ...card.creditNotes.map(note => ({ key: `n${note.id}`, at: note.date, order: 1, id: note.id, node: (
      <button type="button" className="flex w-full items-start gap-3 p-3 text-left hover:bg-muted/50" onClick={() => view(note.invoiceId)}>
        <span className="min-w-0 flex-1"><span className="font-medium">Nota kredit</span> <span className="font-mono text-xs text-muted-foreground">{note.number}</span>
          <span className="block text-xs text-muted-foreground">{fullDate(note.date)} · {note.reason}{note.toBalance > 0 && ` · ${rupiah(note.toBalance)} ke saldo`}{note.sessions > 0 && ` · ${note.sessions} sesi dibatalkan`}{note.voided && ` · dibatalkan: ${note.voidReason}`}</span></span>
        <span className={note.voided ? 'whitespace-nowrap tabular-nums text-muted-foreground line-through' : 'whitespace-nowrap tabular-nums'}>−{rupiah(note.amount)}</span>
      </button>
    ) })),
    ...card.payments.map(payment => ({ key: `p${payment.id}`, at: payment.paidOn, order: 2, id: payment.id, node: payment.number === null ? <Unreceived payment={payment} /> : (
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
  const sending = useSendBill()
  const query = useQuery<Card>({ queryKey: [`/api/bimbel/students/${id}/card`] })
  const drawer = useViewParam('tagihan')
  const [paying, setPaying] = useState<PayTarget | null>(null)
  const [stopping, setStopping] = useState<Enrollment | null>(null)
  const { pusat } = useBranch()
  const [dialog, setDialog] = useState<'edit' | 'enroll' | 'use' | 'refund' | { undo: BalanceEntry } | { discount: number } | { pause: number | null } | { resume: number | null } | { refill: number } | { debt: Enrollment } | null>(null)
  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  const card = query.data
  if (!card) return <EmptyState icon={UserRound} title="Siswa tidak ditemukan" description={query.error?.message} />
  const { student } = card
  const open = card.invoices.filter(invoice => invoice.owed > 0)
  const late = open.filter(invoice => invoice.dueOn < today)
  const sum = (invoices: typeof open) => invoices.reduce((total, invoice) => total + invoice.owed, 0)
  const present = student.status === 'aktif' && !student.archived
  const active = card.enrollments.filter(enrollment => enrollment.status === 'aktif')
  const close = () => setDialog(null)
  const target = { studentId: student.id, studentName: student.name, parentName: student.parentName }
  const balance = balanceIn(card.ledger)
  // From the card as it is now: ending a discount keeps the dialog open.
  const discounted = dialog && typeof dialog === 'object' && 'discount' in dialog ? card.enrollments.flatMap(enrollment => enrollment.fees.map(fee => ({ enrollment, fee }))).find(({ fee }) => fee.id === dialog.discount) : null
  return (
    <div className="space-y-6">
      <PageHeader back={{ to: '/app/siswa', label: 'Siswa' }} title={<span className="inline-flex flex-wrap items-center gap-2">{student.name}<Badge variant={STATUS_VARIANT[student.status]}>{STATUS_LABEL[student.status]}</Badge>{student.archived && <Badge variant="outline">Arsip</Badge>}</span>}
        description={`${gradeLabel(student.grade)} · ${student.branchName} · guru ${student.teacherName ?? 'belum ada'} · orang tua ${student.parentName}, ${student.parentPhone}`}
        actions={<>
          <Button variant="outline" onClick={() => setDialog('edit')}><Pencil />Ubah data</Button>
          {present && active.length > 0 && <Button variant="outline" onClick={() => setDialog({ pause: null })}><Pause />Cuti</Button>}
          {student.status === 'cuti' && !student.archived && <Button variant="outline" onClick={() => setDialog({ resume: null })}><Play />Aktifkan lagi</Button>}
          {open.length > 0 && <Button variant="outline" onClick={() => sending.send({ ...target, parentPhone: student.parentPhone }, open)}><sending.icon />{sending.label}</Button>}
          {open.length > 0 && <Button onClick={() => setPaying(target)}><Banknote />Bayar</Button>}
        </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Belum dibayar" value={<BigMoney value={sum(open)} />} hint={`${open.length} tagihan`} />
        <StatCard label="Lewat jatuh tempo" value={<BigMoney value={sum(late)} className={late.length ? 'text-destructive' : undefined} />} hint={`${late.length} tagihan`} />
        <BalanceStat balance={balance} central={pusat} onDeposit={() => setPaying({ ...target, deposit: true })} onUse={open.length ? () => setDialog('use') : undefined} onRefund={() => setDialog('refund')} />
      </div>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Program</h2>{present && <Button size="sm" variant="outline" onClick={() => setDialog('enroll')}><Plus />Daftarkan ke program</Button>}</div>
        {card.enrollments.length === 0 ? <p className="text-sm text-muted-foreground">Belum ikut program, jadi belum ada yang ditagih.</p> : <div className="grid items-start gap-3 md:grid-cols-2">{card.enrollments.map(enrollment => <EnrollmentTile key={enrollment.id} enrollment={enrollment} today={today} canDiscount={card.discounts.length > 0} onDiscount={fee => setDialog({ discount: fee.id })} onStop={() => setStopping(enrollment)} onRefill={() => setDialog({ refill: enrollment.id })} onDebt={student.archived ? undefined : () => setDialog({ debt: enrollment })} onPause={present ? () => setDialog({ pause: enrollment.id }) : undefined} onResume={present ? () => setDialog({ resume: enrollment.id }) : undefined} />)}</div>}
      </section>
      {card.lessons.length > 0 && <section className="space-y-3"><h2 className="font-semibold">Kehadiran</h2><Lessons lessons={card.lessons} view={drawer.open} /></section>}
      {card.ledger.length > 0 && <section className="space-y-3"><h2 className="font-semibold">Buku saldo</h2><Ledger entries={card.ledger} onUndo={pusat ? entry => setDialog({ undo: entry }) : undefined} /></section>}
      <section className="space-y-3"><h2 className="font-semibold">Riwayat tagihan dan pembayaran</h2><History card={card} view={drawer.open} /></section>

      <InvoiceDrawer id={drawer.id} onOpen={drawer.open} onClose={drawer.close} onPay={setPaying} />
      {sending.dialog}
      {paying && <PaySheet {...paying} onClose={() => setPaying(null)} />}
      {stopping && <StopDialog enrollment={stopping} onClose={() => setStopping(null)} />}
      {discounted && <FeeDiscountDialog studentName={student.name} enrollment={discounted.enrollment} fee={discounted.fee} options={card.discounts} onClose={close} />}
      {dialog && typeof dialog === 'object' && 'pause' in dialog && <PauseDialog student={student} enrollmentId={dialog.pause ?? undefined} onClose={close} />}
      {dialog && typeof dialog === 'object' && 'resume' in dialog && <ResumeDialog student={student} enrollmentId={dialog.resume ?? undefined} onClose={close} />}
      {dialog && typeof dialog === 'object' && 'refill' in dialog && <Refill enrollmentId={dialog.refill} onClose={close} />}
      {dialog && typeof dialog === 'object' && 'debt' in dialog && <SettleDebtDialog enrollment={dialog.debt} onClose={close} />}
      {dialog === 'use' && <UseBalanceDialog student={student} onClose={close} />}
      {dialog === 'refund' && <RefundDialog student={student} balance={balance} onClose={close} />}
      {dialog && typeof dialog === 'object' && 'undo' in dialog && <UndoDialog entry={{ id: dialog.undo.id, kind: dialog.undo.kind as 'pakai' | 'kembali', amount: -dialog.undo.delta, used: dialog.undo.used }} studentName={student.name} onClose={close} />}
      {dialog === 'edit' && <StudentForm student={student} branchId={student.branchId} onClose={close} />}
      {dialog === 'enroll' && <EnrollSheet student={student} taken={active.map(enrollment => enrollment.programId)} billed={card.billed} onClose={close} />}
    </div>
  )
}
