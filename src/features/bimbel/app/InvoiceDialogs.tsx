/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Banknote, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { date, request } from '@/ui/shared'
import { INVOICE_STATUS_LABEL, invoiceText, rupiah, type AutoBillingSettings, type CreditNote, type Invoice, type InvoiceDetail, type InvoicePayment, type InvoiceRun, type InvoiceStatus } from '../contract'
import { monthLabel } from '../periods'
import { CreditNoteDialog, UndoDialog, VoidCreditNoteDialog } from './Balance'
import { branchParam, useBranch } from './branch'
import { Field } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { UsedWarning } from './Packages'
import type { PayTarget } from './PaySheet'
import { VoidReceiptDialog, receiptUrl } from './receipts'

const VARIANT: Record<InvoiceStatus, 'default' | 'secondary' | 'outline'> = { belum_bayar: 'secondary', sebagian: 'outline', lunas: 'default', batal: 'outline' }
export const InvoiceBadge = ({ status }: { status: InvoiceStatus }) => <Badge variant={VARIANT[status]} className={status === 'batal' ? 'text-muted-foreground' : undefined}>{INVOICE_STATUS_LABEL[status]}</Badge>
/** A transfer for this invoice was recorded and waits: do not record it again. */
export const WaitingBadge = () => <Badge variant="outline" className="border-warning/50 text-warning">Transfer menunggu</Badge>

/** `Buat tagihan`: one month for the branch (or all branches). The answer says how many were made, existed, and had no price. */
export function GenerateDialog({ branchId, month, onClose }: { branchId: number | null; month: string; onClose: () => void }) {
  const today = useDefaults()?.today.slice(0, 7)
  const [value, setValue] = useState(today && month > today ? today : month)
  const [result, setResult] = useState<InvoiceRun | null>(null)
  if (result) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tagihan {monthLabel(value)}</DialogTitle><DialogDescription>{result.created} tagihan baru. {result.existing} biaya sudah ditagih sebelumnya.</DialogDescription></DialogHeader>
          {result.noPrice.length > 0 && (
            <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Harga belum diatur untuk {result.noPrice.length} siswa:</p>
              <p>{result.noPrice.join(', ')}</p>
            </div>
          )}
          <div className="flex justify-end"><Button onClick={onClose}>Tutup</Button></div>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <FormDialog title="Buat tagihan" description={`${branchId ? 'Untuk cabang yang dipilih' : 'Untuk semua cabang aktif'}. Menerbitkan biaya berkala dan cicilan bulan itu yang belum ada, dan kunjungan yang belum ditagih dari bulan yang sudah selesai. Menjalankannya dua kali tidak membuat tagihan ganda.`}
      submit="Buat tagihan" busyLabel="Membuat…" onClose={onClose}
      onSubmit={async () => {
        const [year, month] = value.split('-').map(Number)
        setResult(await request<InvoiceRun>(`/api/bimbel/invoices/generate${branchParam(branchId)}`, 'POST', { year, month }))
      }}>
      <Field label="Bulan" htmlFor="gen-month"><Input id="gen-month" type="month" value={value} max={today} onChange={e => setValue(e.target.value)} required /></Field>
    </FormDialog>
  )
}

const usedOn = (invoice: Pick<InvoiceDetail, 'lines'>) => invoice.lines.reduce((sum, line) => sum + (line.pack?.used ?? 0), 0)

export function VoidInvoiceDialog({ invoice, onClose }: { invoice: Pick<InvoiceDetail, 'id' | 'studentName' | 'total' | 'lines' | 'lateOf'>; onClose: () => void }) {
  const [again, setAgain] = useState(false)
  if (invoice.lateOf) return (
    <FormDialog title="Hapus denda" description={`${invoice.studentName}: ${invoiceText(invoice)}, ${rupiah(invoice.total)}. Denda ini tidak akan terbit lagi.`} submit="Hapus denda" busyLabel="Menghapus…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/invoices/${invoice.id}/void`, 'POST', { reason: data.get('reason') }); toast.success('Denda dihapus dan tidak akan terbit lagi.'); onClose() }}>
      <Field label="Alasan" htmlFor="cancel-reason"><Input id="cancel-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
  return (
    <FormDialog title="Batalkan tagihan" description={`${invoice.studentName}: ${invoiceText(invoice)}, ${rupiah(invoice.total)}.`} submit="Batalkan tagihan" busyLabel="Membatalkan…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/invoices/${invoice.id}/void`, 'POST', { reason: data.get('reason'), again }); toast.success('Tagihan dibatalkan.'); onClose() }}>
      <UsedWarning used={usedOn(invoice)} />
      <Field label="Alasan" htmlFor="cancel-reason"><Input id="cancel-reason" name="reason" required maxLength={300} /></Field>
      <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={again} onCheckedChange={(value) => setAgain(value === true)} />
        <span>Boleh ditagih ulang<span className="block text-xs text-muted-foreground">Centang bila tagihannya salah dan harus terbit lagi. Bila tidak, periode ini tidak akan ditagih lagi.</span></span></label>
    </FormDialog>
  )
}

const Row = ({ label, hint, value, strong }: { label: string; hint?: string; value: number; strong?: boolean }) => (
  <div className={strong ? 'flex justify-between gap-4 font-medium' : 'flex justify-between gap-4'}><span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span><span className="whitespace-nowrap tabular-nums">{value < 0 ? '−' : ''}{rupiah(Math.abs(value))}</span></div>
)

/** Uses of balance or credit notes in the drawer: nothing at all while there are none. */
function Records({ title, undoLabel, rows }: { title: string; undoLabel: string; rows: { id: number; text: ReactNode; detail: string; amount: string; voided: boolean; undo?: () => void }[] }) {
  return rows.length > 0 && (
    <section className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      <ul className="divide-y rounded-lg border">
        {rows.map(row => (
          <li key={row.id} className="flex items-center gap-2 p-3">
            <div className="min-w-0 flex-1"><div className={row.voided ? 'text-muted-foreground' : undefined}>{row.text}</div><div className="text-xs text-muted-foreground">{row.detail}</div></div>
            <span className={row.voided ? 'whitespace-nowrap text-muted-foreground line-through tabular-nums' : 'whitespace-nowrap tabular-nums'}>{row.amount}</span>
            {row.undo && !row.voided && <Button size="icon" variant="ghost" aria-label={undoLabel} title={undoLabel} onClick={row.undo}><Undo2 /></Button>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const InvoiceLink = ({ to, onOpen }: { to: { id: number; number: string }; onOpen: (id: number) => void }) => <button type="button" className="font-mono text-xs text-primary underline" onClick={() => onOpen(to.id)}>{to.number}</button>

type Asking = { invoice: InvoiceDetail } | { receipt: InvoicePayment } | { credit: InvoiceDetail['lines'][number] } | { note: CreditNote } | { use: { id: number; amount: number; used: number } }

/** One invoice: its lines, what paid it (receipts, balance), its credit notes, and voiding any of them. */
export function InvoiceDrawer({ id, onOpen, onClose, onPay }: { id: string | null; onOpen: (id: number) => void; onClose: () => void; onPay: (target: PayTarget) => void }) {
  const { pusat } = useBranch()
  const query = useQuery<InvoiceDetail>({ queryKey: [`/api/bimbel/invoices/${id}`], enabled: id !== null })
  const [asking, setAsking] = useState<Asking | null>(null)
  const invoice = query.data
  const close = () => setAsking(null)
  const credited = invoice?.lines.reduce((sum, line) => sum + line.credited, 0) ?? 0
  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} loading={query.isLoading} error={query.error?.message} onRetry={() => void query.refetch()}
      title={invoice?.studentName} status={invoice && <span className="inline-flex flex-wrap gap-1"><InvoiceBadge status={invoice.status} />{invoice.waiting && <WaitingBadge />}</span>}
      subtitle={invoice && <><span className="font-mono text-xs">{invoice.number}</span><br />Terbit {fullDate(invoice.issuedOn)}, jatuh tempo {fullDate(invoice.dueOn)}</>}
      actions={invoice && invoice.status !== 'batal' && <>
        {invoice.owed > 0 && <Button size="sm" onClick={() => onPay({ studentId: invoice.studentId, studentName: invoice.studentName, parentName: invoice.parentName, invoiceId: invoice.id })}><Banknote />Bayar</Button>}
        {invoice.owed === invoice.total && <Button size="sm" variant="outline" onClick={() => setAsking({ invoice })}><Undo2 />{invoice.lateOf ? 'Hapus denda' : 'Batalkan tagihan'}</Button>}
      </>}>
      {invoice && (
        <div className="space-y-5 text-sm">
          {invoice.status === 'batal' && <p className="text-muted-foreground">Dibatalkan: {invoice.voidReason}{invoice.lateOf && '. Denda ini tidak akan terbit lagi.'}</p>}
          {invoice.lateOf && <p className="text-muted-foreground">Denda untuk <InvoiceLink to={invoice.lateOf} onOpen={onOpen} />. Satu tagihan hanya kena denda satu kali.</p>}
          {invoice.lateFee && <p className="text-muted-foreground">Dendanya: <InvoiceLink to={invoice.lateFee} onOpen={onOpen} />{invoice.lateFee.voided && ' (dihapus)'}.</p>}
          <div className="space-y-2 rounded-lg border p-4">
            {invoice.lines.map(line => (
              <div key={line.id}>
                <Row label={line.description} hint={line.discount ? `harga ${rupiah(line.amount + line.discount)}, diskon ${rupiah(line.discount)}` : undefined} value={line.amount} />
                {pusat && invoice.status !== 'batal' && line.amount > line.credited && <button type="button" className="min-h-6 text-xs text-primary underline underline-offset-2" aria-label={`Nota kredit untuk ${line.description}`} onClick={() => setAsking({ credit: line })}>Nota kredit</button>}
              </div>
            ))}
            <div className="space-y-1 border-t pt-2"><Row label="Total" value={invoice.total} strong />{credited > 0 && <Row label="Nota kredit" value={-credited} />}<Row label="Dibayar" value={invoice.paid} /><Row label="Sisa" value={invoice.owed} strong /></div>
          </div>
          {(invoice.payments.length > 0 || invoice.uses.length === 0) && <section className="space-y-2">
            <h3 className="font-medium">Kwitansi</h3>
            {invoice.payments.length === 0 ? <p className="text-muted-foreground">Belum ada pembayaran.</p> : (
              <ul className="divide-y rounded-lg border">
                {invoice.payments.map(payment => (
                  <li key={payment.id} className="flex items-center gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <Link to={receiptUrl(payment.id)} className={payment.voided ? 'font-mono text-xs line-through' : 'font-mono text-xs text-primary hover:underline'}>{payment.number}</Link>
                      <div className="text-xs text-muted-foreground">{fullDate(payment.paidOn)} · {payment.method}{payment.voided ? ` · dibatalkan: ${payment.voidReason}` : payment.sentAt ? ' · WA terkirim' : ''}</div>
                    </div>
                    <span className={payment.voided ? 'text-muted-foreground line-through tabular-nums' : 'tabular-nums'}>{rupiah(payment.amount)}</span>
                    {pusat && !payment.voided && <Button size="icon" variant="ghost" aria-label={`Batalkan kwitansi ${payment.number}`} title="Batalkan kwitansi" onClick={() => setAsking({ receipt: payment })}><Undo2 /></Button>}
                  </li>
                ))}
              </ul>
            )}
            {!pusat && invoice.payments.some(payment => !payment.voided) && <p className="text-xs text-muted-foreground">Hanya Admin Pusat yang bisa membatalkan kwitansi.</p>}
          </section>}
          <Records title="Saldo dipakai" undoLabel="Batalkan pemakaian saldo" rows={invoice.uses.map(use => ({
            id: use.id, text: fullDate(use.date), detail: `${use.automatic ? 'otomatis saat terbit' : use.recordedBy ?? '–'}${use.voided ? ' · dibatalkan' : ''}`, amount: rupiah(use.amount), voided: use.voided, undo: pusat ? () => setAsking({ use }) : undefined,
          }))} />
          <Records title="Nota kredit" undoLabel="Batalkan nota kredit" rows={invoice.creditNotes.map(note => ({
            id: note.id, text: note.reason, detail: `${fullDate(note.date)} · ${note.description}${note.toBalance ? ` · ${rupiah(note.toBalance)} ke saldo` : ''}${note.sessions ? ` · ${note.sessions} sesi dibatalkan` : ''}${note.voided ? ` · dibatalkan: ${note.voidReason}` : ''}`, amount: `−${rupiah(note.amount)}`, voided: note.voided, undo: pusat ? () => setAsking({ note }) : undefined,
          }))} />
        </div>
      )}
    </DetailDrawer>
    {asking && ('invoice' in asking ? <VoidInvoiceDialog invoice={asking.invoice} onClose={close} /> : 'receipt' in asking ? <VoidReceiptDialog receipt={asking.receipt} onClose={close} />
      : 'note' in asking ? <VoidCreditNoteDialog note={asking.note} used={invoice && asking.note.amount > asking.note.toBalance ? usedOn({ lines: invoice.lines.filter(line => line.id === asking.note.lineId) }) : 0} onClose={close} /> : invoice && ('credit' in asking ? <CreditNoteDialog invoice={invoice} line={asking.credit} onClose={close} />
      : <UndoDialog entry={{ ...asking.use, kind: 'pakai' }} studentName={invoice.studentName} onClose={close} />))}
  </>
}

/** Automatic billing: on or off, the day (1–28) and when the next run is due. Central admin. */
export function AutoBillingDialog({ onClose }: { onClose: () => void }) {
  const query = useQuery<AutoBillingSettings>({ queryKey: ['/api/bimbel/billing'], gcTime: 0 })
  if (!query.data) return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Tagihan otomatis</DialogTitle></DialogHeader><Skeleton className="h-24 w-full" /></DialogContent></Dialog>
  return <AutoBillingForm initial={query.data} onClose={onClose} />
}

function AutoBillingForm({ initial, onClose }: { initial: AutoBillingSettings; onClose: () => void }) {
  const [on, setOn] = useState(initial.autoBilling)
  const [day, setDay] = useState(String(initial.billingDay))
  return (
    <FormDialog title="Tagihan otomatis" description="Pada tanggal ini, pukul 00.10 waktu lembaga, biaya berkala dan cicilan bulan berjalan, dan kunjungan sampai akhir bulan sebelumnya, ditagih untuk semua cabang aktif. Siswa yang mendaftar di tengah bulan tetap langsung mendapat tagihannya."
      submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async () => {
        const saved = await request<AutoBillingSettings>('/api/bimbel/billing', 'PUT', { autoBilling: on, billingDay: Number(day) })
        toast.success(saved.nextRun ? `Berikutnya ${date.format(new Date(saved.nextRun))}.` : 'Tagihan otomatis dimatikan.')
        onClose()
      }}>
      <label className="flex items-center gap-3 text-sm"><Switch checked={on} onCheckedChange={setOn} />Buat tagihan otomatis setiap bulan</label>
      <Field label="Tanggal (1–28)" htmlFor="auto-day" hint="Dibatasi sampai 28 supaya setiap bulan punya tanggal itu."><Input id="auto-day" type="number" min={1} max={28} value={day} disabled={!on} onChange={e => setDay(e.target.value)} required /></Field>
      {initial.nextRun && on && <p className="text-xs text-muted-foreground">Jadwal sekarang: {date.format(new Date(initial.nextRun))}.</p>}
    </FormDialog>
  )
}
