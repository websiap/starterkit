/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Ban, Pencil, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { isStaff, STUDENT_STATUS_LABEL, type Invoice, type StudentInvoices } from '../contract'
import { Field } from './fields'
import { LineBadge, Money } from './labels'
import { useMe } from './me'
import { StudentExtras } from './StudentExtras'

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

function InvoiceCard({ invoice, admin, onEdit, onCancel }: { invoice: Invoice; admin: boolean; onEdit: () => void; onCancel: () => void }) {
  const paidAny = invoice.lines.some(line => line.paid !== 0)
  return (
    <Card className={invoice.cancelled ? 'opacity-70' : undefined}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-base">{invoice.typeName} <span className="font-normal text-muted-foreground">{invoice.yearName}</span>{invoice.cancelled && <Badge variant="secondary" className="ml-2">Dibatalkan</Badge>}</CardTitle>
          <p className="text-sm text-muted-foreground">Tagihan <Money value={invoice.tariff} /> · dibayar <Money value={invoice.paid} /> · {invoice.remaining < 0 ? <>lebih bayar <Money value={-invoice.remaining} /></> : <>sisa <Money value={invoice.remaining} className="font-medium text-foreground" /></>}</p>
          {invoice.cancelled && invoice.cancelReason && <p className="text-xs text-muted-foreground">Alasan: {invoice.cancelReason}</p>}
        </div>
        {admin && !invoice.cancelled && <div className="flex gap-1">
          <Button variant="outline" size="sm" onClick={onEdit}><Pencil />Ubah tarif</Button>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={paidAny} title={paidAny ? 'Sudah ada pembayaran' : undefined}><Ban />Batalkan</Button>
        </div>}
      </CardHeader>
      <CardContent className="overflow-x-auto p-0 pb-2">
        <Table>
          <TableHeader><TableRow><TableHead className="pl-4 sm:pl-6">Bulan</TableHead><TableHead className="hidden text-right sm:table-cell">Tarif</TableHead><TableHead className="hidden text-right sm:table-cell">Dibayar</TableHead><TableHead className="hidden text-right sm:table-cell">Sisa</TableHead><TableHead className="pr-4 sm:pr-6">Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {invoice.lines.map(line => (
              <TableRow key={line.id}>
                <TableCell className="pl-4 sm:pl-6">{line.label}<div className="text-xs text-muted-foreground sm:hidden"><Money value={line.tariff} /></div>{line.tariff !== line.baseTariff && <div className="text-xs text-muted-foreground line-through"><Money value={line.baseTariff} /></div>}</TableCell>
                <TableCell className="hidden text-right sm:table-cell"><Money value={line.tariff} /></TableCell>
                <TableCell className="hidden text-right sm:table-cell"><Money value={line.paid} /></TableCell>
                <TableCell className="hidden text-right sm:table-cell"><Money value={Math.max(0, line.remaining)} /></TableCell>
                <TableCell className="pr-4 sm:pr-6"><LineBadge state={line.state} remaining={line.remaining} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

/** One student: details and invoices of every year, newest first. Bendahara edits tariffs and cancels invoices. */
export default function StudentDetail() {
  const { id } = useParams()
  const { me } = useMe()
  const query = useQuery<StudentInvoices>({ queryKey: [`/api/schoolpay/students/${id}/invoices`], enabled: isStaff(me?.role) })
  const [dialog, setDialog] = useState<{ edit?: Invoice; cancel?: Invoice } | null>(null)
  if (query.isLoading || !me) return <Skeleton className="h-60 w-full" />
  if (!query.data) return <EmptyState title="Siswa tidak ditemukan" description={query.error?.message} />
  const { student, invoices } = query.data
  const admin = me.role === 'bendahara'
  const open = invoices.filter(invoice => !invoice.cancelled)
  const remaining = open.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, line.remaining), 0), 0)
  const overpaid = open.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, -line.remaining), 0), 0)

  return (
    <div className="space-y-6">
      <PageHeader title={student.name} back={{ to: '/app/siswa', label: 'Siswa' }}
        description={<>NIS {student.nis} · {student.className ?? 'tanpa kelas'} · {STUDENT_STATUS_LABEL[student.status]}{student.archived ? ' · diarsipkan' : ''}{student.guardianName ? ` · Wali: ${student.guardianName}` : ''}{student.guardianPhone ? ` (${student.guardianPhone})` : ''}</>} />
      <div className="grid grid-cols-2 gap-3">
        <Card><CardContent className="p-4 sm:p-6"><p className="text-sm text-muted-foreground">Sisa tagihan</p><p className="text-xl font-semibold sm:text-2xl"><Money value={remaining} /></p></CardContent></Card>
        <Card><CardContent className="p-4 sm:p-6"><p className="text-sm text-muted-foreground">Lebih bayar</p><p className="text-xl font-semibold sm:text-2xl"><Money value={overpaid} /></p></CardContent></Card>
      </div>
      <StudentExtras student={student} />
      <section className="space-y-3">
        <h2 className="font-semibold">Tagihan</h2>
        {invoices.length === 0 ? <EmptyState icon={Receipt} title="Belum ada tagihan" description={admin ? 'Buat tagihan dari halaman Jenis pembayaran.' : 'Bendahara belum membuat tagihan untuk siswa ini.'} />
          : invoices.map(invoice => <InvoiceCard key={invoice.id} invoice={invoice} admin={admin} onEdit={() => setDialog({ edit: invoice })} onCancel={() => setDialog({ cancel: invoice })} />)}
      </section>
      {dialog?.edit && <EditLines invoice={dialog.edit} onClose={() => setDialog(null)} />}
      {dialog?.cancel && <CancelInvoice invoice={dialog.cancel} onClose={() => setDialog(null)} />}
    </div>
  )
}
