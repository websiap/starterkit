/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { ArrowLeftRight, Check, Search } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { gradeLabel, rupiah, type FoundRequest, type ReceiptSummary, type RequestStatus, type Transfer, type TransferRequest } from '../contract'
import { branchParam, useBranch } from './branch'
import { Field, Warn } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PaymentRulesDialog } from './PaymentRules'
import { PaidDialog } from './receipts'

// Incoming transfers (SPEC 6.12): find one by the amount on the bank statement, verify or refuse those that wait, and the
// bills sent with a unique code.

const Fact = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd></div>

const StudentName = ({ student, all }: { student: Pick<Transfer, 'studentId' | 'studentName' | 'grade' | 'branchName'>; /** Every branch is on the page. */ all: boolean }) => (
  <div className="min-w-0"><Link className="font-medium hover:text-primary hover:underline" to={`/app/siswa/${student.studentId}`}>{student.studentName}</Link><div className="text-xs text-muted-foreground">{gradeLabel(student.grade)}{all && ` · ${student.branchName}`}</div></div>
)

/** Verifies a waiting transfer; `busy` while it does. Another admin may have been first: then the page is read again. */
function useVerify(onDone: (payment: ReceiptSummary) => void) {
  const [busy, setBusy] = useState(false)
  async function send(path: string, input: object, failed: string) {
    setBusy(true)
    try { onDone(await request<ReceiptSummary>(path, 'POST', input)) }
    catch (error) { toast.error(error instanceof Error ? error.message : failed); void queryClient.invalidateQueries() }
    finally { setBusy(false) }
  }
  return { busy, verify: (id: number) => send(`/api/bimbel/transfers/${id}/verify`, {}, 'Gagal memverifikasi transfer.'), record: (id: number, input: { paidOn: string; verify: boolean }) => send(`/api/bimbel/transfers/requests/${id}/record`, input, 'Gagal mencatat transfer.') }
}

/** `Cari transfer`: the exact amount from the statement names the student and the invoices. */
function FindTransfer({ today, all, onDone }: { today: string; all: boolean; onDone: (payment: ReceiptSummary) => void }) {
  const [amount, setAmount] = useState<number | null>(null)
  const [result, setResult] = useState<{ amount: number; found: FoundRequest | null } | null>(null)
  const [paidOn, setPaidOn] = useState('')
  const [searching, setSearching] = useState(false)
  const { busy, verify, record } = useVerify((payment) => { setResult(null); setAmount(null); onDone(payment) })
  async function find(event: FormEvent) {
    event.preventDefault()
    if (!amount) return
    setSearching(true)
    try { setResult({ amount, ...await request<{ found: FoundRequest | null }>('/api/bimbel/transfers/find', 'POST', { amount }) }) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mencari transfer.') }
    finally { setSearching(false) }
  }
  const found = result?.found
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div><h2 className="font-semibold">Cari transfer</h2><p className="text-sm text-muted-foreground">Ketik nominal persis seperti di mutasi rekening.</p></div>
      <form className="flex flex-wrap gap-2" onSubmit={event => void find(event)}>
        <NumberInput className="w-full sm:w-56" prefix="Rp" min={1} placeholder="200.217" aria-label="Nominal di mutasi" value={amount} onChange={value => { setAmount(value); setResult(null) }} />
        <Button type="submit" disabled={searching || !amount}><Search />Cari transfer</Button>
      </form>
      {result && (!found ? (
        <div className="space-y-1 rounded-lg border p-4 text-sm"><p className="font-medium">Tidak ada tagihan terbuka dengan nominal {rupiah(result.amount)}.</p>
          <p className="text-muted-foreground">Bisa jadi orang tua membulatkan nominalnya, atau masa berlakunya habis. Cari siswanya di <Link className="text-primary underline" to="/app/spp?tab=tunggakan">Tunggakan</Link>, lalu catat pembayarannya sendiri.</p></div>
      ) : (
        <div className="space-y-3 rounded-lg border border-success/40 bg-success/10 p-4 text-sm">
          <div className="flex items-start justify-between gap-3"><StudentName student={found} all={all} /><div className="font-semibold whitespace-nowrap tabular-nums">{rupiah(found.payable)}</div></div>
          <div>{found.invoices.map((text, i) => <div key={i}>{text}</div>)}</div>
          {found.waiting ? <>
            <p className="text-muted-foreground">Transfer ini sudah dicatat{found.waiting.recordedBy && ` oleh ${found.waiting.recordedBy}`} dan menunggu verifikasi.</p>
            <Button size="sm" disabled={busy} onClick={() => void verify(found.waiting!.paymentId)}><Check />Verifikasi</Button>
          </> : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="w-full space-y-1 text-xs text-muted-foreground sm:w-auto">Tanggal transfer<Input type="date" className="bg-background text-foreground" max={today} value={paidOn || today} onChange={e => setPaidOn(e.target.value)} /></label>
              <Button disabled={busy} onClick={() => void record(found.id, { paidOn: paidOn || today, verify: true })}>Catat dan verifikasi</Button>
              <Button variant="outline" disabled={busy} onClick={() => void record(found.id, { paidOn: paidOn || today, verify: false })}>Catat dulu</Button>
            </div>
          )}
        </div>
      ))}
    </section>
  )
}

const REQUEST_STATUS: Record<RequestStatus, [string, string]> = {
  terbuka: ['Belum ditransfer', 'border-warning/50 text-warning'], menunggu: ['Menunggu verifikasi', ''], terpakai: ['Sudah diterima', 'border-success/50 text-success'], batal: ['Diganti', 'text-muted-foreground'], kedaluwarsa: ['Kedaluwarsa', 'text-muted-foreground'],
}

/** `Tagihan terkirim`: the bills sent with an exact amount, newest first. */
function SentBills({ branchId }: { branchId: number | null }) {
  const items = useQuery<{ items: TransferRequest[] }>({ queryKey: [`/api/bimbel/transfers/requests${branchParam(branchId)}`] }).data?.items
  if (!items) return <Skeleton className="h-40 w-full" />
  if (!items.length) return <EmptyState icon={ArrowLeftRight} title="Belum ada tagihan yang dikirim dengan kode." />
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border"><Table>
        <TableHeader><TableRow><TableHead>Siswa</TableHead><TableHead>Tagihan</TableHead><TableHead className="text-right">Nominal tepat</TableHead><TableHead>Kode</TableHead><TableHead>Dikirim</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>{items.map(item => (
          <TableRow key={item.id}>
            <TableCell className="min-w-36"><StudentName student={item} all={!branchId} /></TableCell>
            <TableCell className="min-w-40">{item.invoices.map((text, i) => <div key={i}>{text}</div>)}</TableCell>
            <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">{rupiah(item.payable)}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{item.code ?? <span className="text-warning">tanpa kode</span>}</TableCell>
            <TableCell className="whitespace-nowrap">{fullDate(item.sentOn)}<span className="block text-xs text-muted-foreground">sampai {fullDate(item.expiresOn)}</span></TableCell>
            <TableCell><Badge variant="outline" className={REQUEST_STATUS[item.status][1]}>{REQUEST_STATUS[item.status][0]}</Badge></TableCell>
          </TableRow>
        ))}</TableBody>
      </Table></div>
      {items.length === 100 && <p className="text-xs text-muted-foreground">100 yang terbaru.</p>}
    </div>
  )
}

function WaitingCard({ transfer, all, onDone, onReject }: { transfer: Transfer; all: boolean; onDone: (payment: ReceiptSummary) => void; onReject: () => void }) {
  const { busy, verify } = useVerify(onDone)
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3"><StudentName student={transfer} all={all} />
        <div className="text-right"><div className="text-lg font-semibold whitespace-nowrap tabular-nums">{rupiah(transfer.amount)}</div><div className="text-xs text-muted-foreground">{fullDate(transfer.paidOn)}</div></div></div>
      <dl className="space-y-1"><Fact label="Pengirim" value={transfer.payerName || '–'} /><Fact label="Dicatat oleh" value={transfer.recordedBy ?? '–'} />{transfer.code !== null && <Fact label="Kode unik" value={String(transfer.code)} />}</dl>
      <div className="rounded-md bg-muted/60 p-3">{transfer.invoices.length ? transfer.invoices.map((text, i) => <div key={i}>{text}</div>) : 'Setoran saldo'}</div>
      {transfer.surplus > 0 && <Warn>{rupiah(transfer.surplus)} tidak lagi dibutuhkan, karena tagihannya sudah dibayar atau berubah. Bila diverifikasi, uang itu masuk saldo siswa.</Warn>}
      <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void verify(transfer.id)}><Check />Verifikasi</Button><Button size="sm" variant="outline" disabled={busy} onClick={onReject}>Tolak</Button></div>
    </section>
  )
}

function RejectDialog({ transfer, onDone, onClose }: { transfer: Transfer; onDone: () => void; onClose: () => void }) {
  return (
    <FormDialog title="Tolak transfer" description={`${transfer.studentName}, ${rupiah(transfer.amount)}. Tagihannya tetap terbuka${transfer.reopens ? ' dan kodenya bisa dicari lagi' : ''}. Tidak ada kwitansi atau entri kas yang dibuat.`} submit="Tolak transfer" busyLabel="Menolak…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/transfers/${transfer.id}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Transfer ditolak. Tagihannya tetap terbuka.'); onDone(); onClose() }}>
      <Field label="Alasan" htmlFor="reject-reason"><Input id="reject-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

export default function Transfers() {
  const { me, pusat, branchId, branch } = useBranch()
  const defaults = useDefaults(), verifying = defaults?.verifyTransfers
  const [tab, setTab] = useState<'menunggu' | 'terkirim'>('menunggu')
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
      {defaults?.uniqueCode && <FindTransfer today={defaults.today} all={!branchId} onDone={setReceived} />}
      <section className="space-y-3">
        <Tabs value={tab} onValueChange={value => setTab(value as typeof tab)}><TabsList><TabsTrigger value="menunggu">Menunggu verifikasi{items && ` (${items.length})`}</TabsTrigger><TabsTrigger value="terkirim">Tagihan terkirim</TabsTrigger></TabsList></Tabs>
        {tab === 'terkirim' ? <SentBills branchId={branchId} /> : !items ? <Skeleton className="h-40 w-full" /> : items.length === 0 ? <EmptyState icon={ArrowLeftRight} title="Tidak ada transfer yang menunggu." /> : <>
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
