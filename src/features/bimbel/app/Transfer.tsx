/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { ArrowLeftRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { gradeLabel, rupiah, type ReceiptSummary, type Transfer } from '../contract'
import { branchParam, useBranch } from './branch'
import { Field, Warn } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PaymentRulesDialog } from './PaymentRules'
import { PaidDialog } from './receipts'

// Incoming transfers (SPEC 6.12): verify or refuse them against the bank statement.

const Fact = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd></div>

const StudentName = ({ student, all }: { student: Pick<Transfer, 'studentId' | 'studentName' | 'grade' | 'branchName'>; /** Every branch is on the page. */ all: boolean }) => (
  <div className="min-w-0"><Link className="font-medium hover:text-primary hover:underline" to={`/app/siswa/${student.studentId}`}>{student.studentName}</Link><div className="text-xs text-muted-foreground">{gradeLabel(student.grade)}{all && ` · ${student.branchName}`}</div></div>
)

function WaitingCard({ transfer, all, onDone, onReject }: { transfer: Transfer; all: boolean; onDone: (payment: ReceiptSummary) => void; onReject: () => void }) {
  const [busy, setBusy] = useState(false)
  async function verify() {
    setBusy(true)
    try { onDone(await request<ReceiptSummary>(`/api/bimbel/transfers/${transfer.id}/verify`, 'POST', {})) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memverifikasi transfer.'); void queryClient.invalidateQueries() /* another admin was first */ }
    finally { setBusy(false) }
  }
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3"><StudentName student={transfer} all={all} />
        <div className="text-right"><div className="text-lg font-semibold whitespace-nowrap tabular-nums">{rupiah(transfer.amount)}</div><div className="text-xs text-muted-foreground">{fullDate(transfer.paidOn)}</div></div></div>
      <dl className="space-y-1"><Fact label="Pengirim" value={transfer.payerName || '–'} /><Fact label="Dicatat oleh" value={transfer.recordedBy ?? '–'} /></dl>
      <div className="rounded-md bg-muted/60 p-3">{transfer.invoices.length ? transfer.invoices.map((text, i) => <div key={i}>{text}</div>) : 'Setoran saldo'}</div>
      {transfer.surplus > 0 && <Warn>{rupiah(transfer.surplus)} tidak lagi dibutuhkan, karena tagihannya sudah dibayar atau berubah. Bila diverifikasi, uang itu masuk saldo siswa.</Warn>}
      <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void verify()}><Check />Verifikasi</Button><Button size="sm" variant="outline" disabled={busy} onClick={onReject}>Tolak</Button></div>
    </section>
  )
}

function RejectDialog({ transfer, onDone, onClose }: { transfer: Transfer; onDone: () => void; onClose: () => void }) {
  return (
    <FormDialog title="Tolak transfer" description={`${transfer.studentName}, ${rupiah(transfer.amount)}. Tagihannya tetap terbuka. Tidak ada kwitansi atau entri kas yang dibuat.`} submit="Tolak transfer" busyLabel="Menolak…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/transfers/${transfer.id}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Transfer ditolak. Tagihannya tetap terbuka.'); onDone(); onClose() }}>
      <Field label="Alasan" htmlFor="reject-reason"><Input id="reject-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

export default function Transfers() {
  const { me, pusat, branchId, branch } = useBranch()
  const verifying = useDefaults()?.verifyTransfers
  const { refresh } = useOutletContext<Workspace>()
  const [rejecting, setRejecting] = useState<Transfer | null>(null)
  const [received, setReceived] = useState<ReceiptSummary | null>(null)
  const [options, setOptions] = useState(false)
  const allowed = me?.role === 'pusat' || me?.role === 'cabang'
  const items = useQuery<{ items: Transfer[] }>({ queryKey: [`/api/bimbel/transfers${branchParam(branchId)}`], enabled: allowed }).data?.items
  if (!me) return <Skeleton className="h-40 w-full" />
  if (!allowed) return <EmptyState icon={ArrowLeftRight} title="Halaman ini bukan untuk Anda" description="Tagihan dan kas dikelola admin." />
  // With verification off, the last one takes the sidebar entry along.
  const settled = () => { if (!verifying && items?.length === 1) refresh() }
  return (
    <div className="space-y-6">
      <PageHeader title="Transfer" description={branch ? branch.name : 'Semua cabang'} />
      {verifying === false && <Warn>Verifikasi transfer sedang dimatikan: transfer baru langsung diterima.{!!items?.length && ' Yang sudah menunggu tetap bisa diverifikasi di sini.'}{pusat && <> <button type="button" className="font-medium underline" onClick={() => setOptions(true)}>Pengaturan</button></>}</Warn>}
      <section className="space-y-3">
        <h2 className="font-semibold">Menunggu verifikasi{items && ` (${items.length})`}</h2>
        {!items ? <Skeleton className="h-40 w-full" /> : items.length === 0 ? <EmptyState icon={ArrowLeftRight} title="Tidak ada transfer yang menunggu." /> : <>
          <p className="text-sm text-muted-foreground">{items.length} transfer, total {rupiah(items.reduce((sum, item) => sum + item.amount, 0))}. Cocokkan dengan mutasi rekening sebelum menekan Verifikasi.</p>
          <div className="grid items-start gap-3 lg:grid-cols-2">{items.map(item => <WaitingCard key={item.id} transfer={item} all={!branchId} onDone={(payment) => { settled(); setReceived(payment) }} onReject={() => setRejecting(item)} />)}</div>
        </>}
      </section>
      {rejecting && <RejectDialog transfer={rejecting} onDone={settled} onClose={() => setRejecting(null)} />}
      {received && <PaidDialog payment={received} onClose={() => setReceived(null)} />}
      {options && <PaymentRulesDialog onClose={() => setOptions(false)} />}
    </div>
  )
}
