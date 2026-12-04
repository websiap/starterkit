/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Ban, ChevronDown, Pencil, Receipt, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { isStaff, lineIsDue, rupiah, STUDENT_STATUS_LABEL, type Invoice, type InvoiceLine, type StudentInvoices, type StudentSavings } from '../contract'
import { Field } from './fields'
import { LineBadge, Money } from './labels'
import { MissingInvoices } from './MissingInvoices'
import { useMe } from './me'
import { longDate } from './ReceiptPage'
import { SavingsPanel } from './Savings'
import { Guardians, PaymentHistory } from './StudentExtras'

function EditLines({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const [tariffs, setTariffs] = useState<(number | null)[]>(invoice.lines.map(line => line.tariff))
  const [all, setAll] = useState<number | null>(null)
  return (
    <FormDialog title={`Ubah tarif ${invoice.typeName}`} description="Tarif boleh lebih kecil dari yang sudah dibayar; selisihnya menjadi lebih bayar. Setiap perubahan tercatat di log audit."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={tariffs.every(t => t !== null)} onClose={onClose}
      onSubmit={async () => {
        const lines = invoice.lines.map((line, index) => ({ id: line.id, tariff: tariffs[index]! })).filter((line, index) => line.tariff !== invoice.lines[index]!.tariff)
        if (lines.length) await request(`/api/schoolpay/invoices/${invoice.id}/lines`, 'PUT', { lines })
        toast.success(lines.length ? 'Tarif disimpan.' : 'Tidak ada yang berubah.')
        onClose()
      }}>
      {invoice.lines.length > 1 && (
        <div className="flex items-end gap-2">
          <Field label="Isi semua bulan" htmlFor="lines-all" className="flex-1"><NumberInput id="lines-all" prefix="Rp" value={all} onChange={setAll} min={0} /></Field>
          <Button type="button" variant="outline" disabled={all === null} onClick={() => setTariffs(invoice.lines.map(() => all))}>Terapkan</Button>
        </div>
      )}
      <div className="max-h-80 space-y-2 overflow-auto pr-1">
        {invoice.lines.map((line, index) => (
          <div key={line.id} className="grid grid-cols-[7.5rem_1fr] items-center gap-2">
            <div className="text-sm"><div>{line.label}</div>{line.paid !== 0 && <div className="text-xs text-muted-foreground">dibayar <Money value={line.paid} /></div>}</div>
            <NumberInput prefix="Rp" value={tariffs[index]!} min={0} aria-label={`Tarif ${line.label}`} onChange={value => setTariffs(current => current.map((t, i) => i === index ? value : t))} />
          </div>
        ))}
      </div>
    </FormDialog>
  )
}

function CancelInvoice({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  return (
    <FormDialog title={`Batalkan tagihan ${invoice.typeName}?`} description="Tagihan batal tidak muncul di kasir dan laporan tunggakan, dan tidak bisa dibuat ulang untuk jenis ini." destructive
      submit="Batalkan tagihan" busyLabel="Membatalkan…" onClose={onClose}
      onSubmit={async (data) => { await request(`/api/schoolpay/invoices/${invoice.id}/cancel`, 'POST', { reason: data.get('reason') }); toast.success('Tagihan dibatalkan.'); onClose() }}>
      <Field label="Alasan" htmlFor="cancel-reason"><Input id="cancel-reason" name="reason" required maxLength={300} autoComplete="off" /></Field>
    </FormDialog>
  )
}

/** One line's payments, as a sheet from the invoice (the payments that paid it, voided ones marked). */
function LinePayments({ line, typeName, onClose }: { line: InvoiceLine; typeName: string; onClose: () => void }) {
  const query = useQuery<{ transactionId: number; number: string; date: string; methodName: string; amount: number; voided: boolean }[]>({ queryKey: [`/api/schoolpay/invoices/lines/${line.id}/payments`] })
  const payments = query.data ?? []
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{typeName} · {line.label}</SheetTitle>
          <SheetDescription>Dibayar <Money value={line.paid} /> dari tagihan <Money value={line.tariff} />.</SheetDescription>
        </SheetHeader>
        <div className="space-y-2 px-4 pb-4">
          {query.isLoading ? <Skeleton className="h-24 w-full" /> : query.error ? <EmptyState title="Riwayat tidak bisa dibuka" description={query.error.message} />
            : payments.length === 0 ? <EmptyState icon={Receipt} title="Belum ada pembayaran" description="Baris ini belum dibayar." />
              : payments.map(payment => (
                <div key={payment.transactionId} className="flex items-center justify-between gap-3 rounded-md border p-3">
                  <div className="min-w-0 text-sm">
                    <Link className="font-medium underline-offset-4 hover:underline" to={`/app/kuitansi/${payment.transactionId}`}>{payment.number}</Link>
                    <div className="text-xs text-muted-foreground">{longDate(payment.date)} · {payment.methodName}{payment.voided ? ' · Dibatalkan' : ''}</div>
                  </div>
                  <Money value={payment.amount} className={payment.voided ? 'text-muted-foreground line-through' : undefined} />
                </div>
              ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function InvoiceCard({ invoice, admin, onEdit, onCancel, onHistory }: { invoice: Invoice; admin: boolean; onEdit: () => void; onCancel: () => void; onHistory: (line: InvoiceLine) => void }) {
  const [open, setOpen] = useState(false)
  const paidAny = invoice.lines.some(line => line.paid !== 0)
  return (
    <Card className={invoice.cancelled ? 'opacity-70' : undefined}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-base">{invoice.typeName} <span className="font-normal text-muted-foreground">{invoice.yearName}</span>{invoice.cancelled && <Badge variant="secondary" className="ml-2">Dibatalkan</Badge>}</CardTitle>
          <p className="text-sm text-muted-foreground">Tagihan <Money value={invoice.tariff} /> · dibayar <Money value={invoice.paid} /> · {invoice.remaining < 0 ? <>lebih bayar <Money value={-invoice.remaining} /></> : <>sisa <Money value={invoice.remaining} className="font-medium text-foreground" /></>}</p>
          {invoice.cancelled && invoice.cancelReason && <p className="text-xs text-muted-foreground">Alasan: {invoice.cancelReason}</p>}
        </div>
        <div className="flex flex-wrap gap-1">
          {admin && !invoice.cancelled && <>
            <Button variant="outline" size="sm" onClick={onEdit}><Pencil />Ubah tarif</Button>
            <Button variant="ghost" size="sm" onClick={onCancel} disabled={paidAny} title={paidAny ? 'Sudah ada pembayaran' : undefined}><Ban />Batalkan</Button>
          </>}
          <Button variant="ghost" size="sm" aria-expanded={open} aria-controls={`invoice-${invoice.id}`} onClick={() => setOpen(current => !current)}>
            <ChevronDown className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />{open ? 'Tutup' : 'Detail'}
          </Button>
        </div>
      </CardHeader>
      {open && (
        <CardContent id={`invoice-${invoice.id}`} className="overflow-x-auto p-0 pb-2">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4 sm:pl-6">Bulan</TableHead><TableHead className="hidden text-right sm:table-cell">Tarif</TableHead><TableHead className="hidden text-right sm:table-cell">Dibayar</TableHead><TableHead className="hidden text-right sm:table-cell">Sisa</TableHead><TableHead className="pr-4 sm:pr-6">Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {invoice.lines.map(line => (
                <TableRow key={line.id}>
                  <TableCell className="pl-4 sm:pl-6">{line.label}<div className="text-xs text-muted-foreground sm:hidden"><Money value={line.tariff} /></div>{line.tariff !== line.baseTariff && <div className="text-xs text-muted-foreground line-through"><Money value={line.baseTariff} /></div>}</TableCell>
                  <TableCell className="hidden text-right sm:table-cell"><Money value={line.tariff} /></TableCell>
                  <TableCell className="hidden text-right sm:table-cell"><Money value={line.paid} /></TableCell>
                  <TableCell className="hidden text-right sm:table-cell"><Money value={Math.max(0, line.remaining)} /></TableCell>
                  <TableCell className="pr-4 sm:pr-6">
                    <div className="flex flex-wrap items-center gap-1">
                      <LineBadge state={line.state} remaining={line.remaining} />
                      {line.paid !== 0 && <Button variant="ghost" size="sm" className="h-7 px-2" aria-label={`Lihat pembayaran ${line.label}`} onClick={() => onHistory(line)}><Receipt />Pembayaran</Button>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      )}
    </Card>
  )
}

/** The sections of a student's page; each has its own address, and the Wali section is for bendahara only. */
const SECTIONS = ['tagihan', 'pembayaran', 'tabungan', 'wali'] as const

/**
 * One student, laid out like a campaign's workspace: the header (name, balance, Bayar) stays on top while the tabs
 * switch between sections, each at its own address (`/app/siswa/:id/tabungan`). Bendahara edits tariffs and cancels invoices.
 */
export default function StudentDetail() {
  const { id, section = 'tagihan' } = useParams()
  const navigate = useNavigate()
  const { me } = useMe()
  const query = useQuery<StudentInvoices>({ queryKey: [`/api/schoolpay/students/${id}/invoices`], enabled: isStaff(me?.role) })
  const savings = useQuery<StudentSavings>({ queryKey: [`/api/schoolpay/students/${id}/savings`], enabled: isStaff(me?.role) })
  const [dialog, setDialog] = useState<{ edit?: Invoice; cancel?: Invoice; history?: { line: InvoiceLine; typeName: string } } | null>(null)
  if (query.isLoading || !me) return <Skeleton className="h-60 w-full" />
  if (!query.data) return <EmptyState title="Siswa tidak ditemukan" description={query.error?.message} />
  const { student, invoices, missing } = query.data
  const admin = me.role === 'bendahara'
  const sections = SECTIONS.filter(name => name !== 'wali' || admin)
  if (!sections.includes(section as (typeof SECTIONS)[number])) return <Navigate replace to={`/app/siswa/${student.id}`} />
  const open = invoices.filter(invoice => !invoice.cancelled)
  const remaining = open.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, line.remaining), 0), 0)
  const arrears = open.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + (lineIsDue({ month: line.month, yearName: invoice.yearName }, me.today) ? Math.max(0, line.remaining) : 0), 0), 0)
  const overpaid = open.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, -line.remaining), 0), 0)
  const address = (name: string) => name === 'tagihan' ? `/app/siswa/${student.id}` : `/app/siswa/${student.id}/${name}`

  return (
    <div className="space-y-6">
      <PageHeader title={student.name} back={{ to: '/app/siswa', label: 'Siswa' }}
        description={<>NIS {student.nis} · {student.className ?? 'tanpa kelas'} · {STUDENT_STATUS_LABEL[student.status]}{student.archived ? ' · diarsipkan' : ''}{student.guardianName ? ` · Wali: ${student.guardianName}` : ''}{student.guardianPhone ? ` (${student.guardianPhone})` : ''}</>}
        actions={<Button asChild><Link to={`/app/kasir?siswa=${student.id}`}><Wallet />Bayar</Link></Button>} />
      {open.length > 0 && (
        <div className={`grid gap-3 ${overpaid > 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <StatCard label="Tunggakan" value={rupiah(arrears)} hint={arrears > 0 ? 'jatuh tempo sampai bulan ini' : 'lunas sampai bulan ini'} />
          <StatCard label="Sisa tagihan setahun" value={rupiah(remaining)} hint="termasuk bulan yang belum jatuh tempo" />
          {overpaid > 0 && <StatCard className="border-amber-300 dark:border-amber-800" label="Lebih bayar" value={rupiah(overpaid)} hint={admin ? 'Pindahkan, setor ke tabungan, atau kembalikan lewat tombol Bayar.' : 'Hanya bendahara yang bisa memindahkan atau mengembalikannya.'} />}
        </div>
      )}
      <Tabs value={section} onValueChange={(next) => navigate(address(next))}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="tagihan">Tagihan</TabsTrigger>
          <TabsTrigger value="pembayaran">Pembayaran</TabsTrigger>
          <TabsTrigger value="tabungan">Tabungan{savings.data ? <> · <Money value={savings.data.balance} /></> : null}</TabsTrigger>
          {admin && <TabsTrigger value="wali">Wali</TabsTrigger>}
        </TabsList>
      </Tabs>
      {section === 'tagihan' && <div className="space-y-4">
        <MissingInvoices studentId={student.id} studentName={student.name} missing={missing} admin={admin} />
        {invoices.length === 0
          ? missing.length === 0 && <EmptyState icon={Receipt} title="Belum ada tagihan" description={student.classId === null ? 'Siswa belum punya kelas di tahun ajaran aktif, jadi belum bisa ditagih.' : 'Tahun ajaran aktif belum punya jenis pembayaran yang aktif.'} />
          : invoices.map(invoice => <InvoiceCard key={invoice.id} invoice={invoice} admin={admin} onEdit={() => setDialog({ edit: invoice })} onCancel={() => setDialog({ cancel: invoice })} onHistory={(line) => setDialog({ history: { line, typeName: invoice.typeName } })} />)}
      </div>}
      {section === 'pembayaran' && <PaymentHistory student={student} />}
      {section === 'tabungan' && <SavingsPanel key={student.id} studentId={student.id} />}
      {section === 'wali' && <Guardians student={student} />}
      {dialog?.edit && <EditLines invoice={dialog.edit} onClose={() => setDialog(null)} />}
      {dialog?.cancel && <CancelInvoice invoice={dialog.cancel} onClose={() => setDialog(null)} />}
      {dialog?.history && <LinePayments line={dialog.history.line} typeName={dialog.history.typeName} onClose={() => setDialog(null)} />}
    </div>
  )
}
