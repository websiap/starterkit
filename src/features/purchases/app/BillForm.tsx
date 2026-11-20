/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { RequestError, request } from '@/ui/shared'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { Contact, ContactHit } from '@/features/contacts/contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor, type EditorSource } from '@/features/items/app/document-editor'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import { addDays } from '@/features/ledger/documents'
import type { Bill, BillInput } from '../contract'
import { printBill } from './bill-print'
import { BillStatusBadge } from './bill-ui'

type Header = { number: string; date: string; dueDate: string; vendorReference: string; notes: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'form', string>>

/** What a new bill starts from when it duplicates another. */
export type BillCopy = EditorSource & { number: string; contact_id: number; contact_name: string; notes: string }

const snapshot = (header: Header, vendor: ComboboxOption | null, editor: string) => JSON.stringify([header, vendor?.value, editor])

/**
 * The bill form page: new (`bill` undefined; `copy` prefills a duplicate, `contact` a vendor) or edit. "Simpan" posts,
 * "Simpan draf" keeps it without entries. A vendor's invoice number that is already on another bill of that vendor
 * asks for confirmation before it is saved.
 */
export function BillForm({ bill, copy, contact }: { bill?: Bill; copy?: BillCopy; contact?: Contact }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = bill ?? copy
  const editor = useDocumentEditor(source, 'buy')
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startVendor: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startTerms = contact?.payment_terms_days ?? 0
  const startDate = bill?.date ?? today
  const initialHeader: Header = {
    number: bill?.number ?? '', date: startDate, dueDate: bill?.due_date ?? addDays(startDate, startTerms),
    vendorReference: bill?.vendor_reference ?? '', notes: source?.notes ?? '',
  }

  const [header, setHeader] = useState<Header>(initialHeader)
  const [vendor, setVendor] = useState<ComboboxOption | null>(startVendor)
  // The due date follows the date and the vendor's terms until it is typed by hand (always typed, when editing).
  const [termsDays, setTermsDays] = useState(startTerms)
  const [dueTouched, setDueTouched] = useState(!!bill)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startVendor, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingVendor, setCreatingVendor] = useState<string | null>(null)
  const [twin, setTwin] = useState<{ message: string; retry: () => void } | null>(null)
  const pendingVendor = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, vendor, editor.snapshot()) !== saved

  function edit(changes: Partial<Header>) {
    const next = { ...header, ...changes }
    if ('dueDate' in changes) setDueTouched(true)
    else if ('date' in changes && !dueTouched) next.dueDate = addDays(next.date, termsDays)
    setHeader(next)
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  async function chooseVendor(option: ComboboxOption | null) {
    setVendor(option)
    setErrors((current) => ({ ...current, contactId: undefined }))
    if (!option) return
    try {
      const chosen = await request<Contact>(`/api/contacts/${option.value}`)
      setTermsDays(chosen.payment_terms_days)
      if (!dueTouched) setHeader((current) => ({ ...current, dueDate: addDays(current.date, chosen.payment_terms_days) }))
    } catch { /* the due date keeps its value; saving checks the vendor again */ }
  }

  const searchVendors = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'vendor' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  async function save(status: 'draft' | 'posted', after: 'view' | 'new' | 'print', leave: (go: () => void) => void, confirmDuplicate = false) {
    if (!vendor) { setErrors({ contactId: 'Pilih pemasok.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: BillInput = {
      ...body, number: header.number, contactId: Number(vendor.value), date: header.date, dueDate: header.dueDate || null, vendorReference: header.vendorReference, notes: header.notes,
      status, ...(confirmDuplicate ? { confirmDuplicate: true } : {}), ...(bill ? { version: bill.version } : {}),
    }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { bill: result } = bill
        ? await request<{ bill: Bill }>(`/api/bills/${bill.id}`, 'PUT', input)
        : await request<{ bill: Bill }>('/api/bills', 'POST', input)
      toast.success(`${result.number} ${status === 'posted' ? 'disimpan' : 'disimpan sebagai draf'}.`)
      if (after === 'print') {
        try { await printBill(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, dueDate: addDays(header.date, 0), vendorReference: '', notes: '' }
        setHeader(fresh); setVendor(null); setTermsDays(0); setDueTouched(false); editor.reset()
        setSaved(snapshot(fresh, null, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/bills/new', { replace: true }))
      } else leave(() => navigate(`/app/bills?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan tagihan.'
      const data = problem instanceof RequestError ? (problem.data as { field?: string; confirm?: boolean }) : {}
      if (data.confirm) { setTwin({ message, retry: () => void save(status, after, leave, true) }); return }
      if (editor.showError(data.field, message)) return
      if (data.field && ['number', 'date', 'dueDate', 'vendorReference', 'notes', 'contactId'].includes(data.field)) setErrors({ [data.field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const postedAlready = !!bill && bill.status !== 'draft'
  const actions: FormAction[] = [
    { id: 'post', label: 'Simpan', primary: true },
    { id: 'draft', label: postedAlready ? 'Jadikan draf' : 'Simpan draf', secondary: true, disabled: postedAlready && !!bill && bill.paid_total + bill.credited_total > 0 },
    { id: 'post-new', label: 'Simpan & buat baru' },
    { id: 'post-print', label: 'Simpan & cetak' },
  ]

  return <>
    <FormPage title={bill ? `Ubah ${bill.number}` : copy ? `Duplikat ${copy.number}` : 'Tagihan pembelian baru'}
      description="Pembelian secara kredit. Tagihan yang disimpan menambah utang kepada pemasok; draf belum dicatat di pembukuan."
      back={{ to: '/app/bills', label: 'Tagihan' }} dirty={dirty} busy={busy} actions={actions}
      status={bill && <BillStatusBadge bill={bill} />}
      onCancel={() => navigate(bill ? `/app/bills?view=${bill.id}` : '/app/bills')}
      onAction={(id, leave) => void save(id === 'draft' ? 'draft' : 'posted', id === 'post-new' ? 'new' : id === 'post-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="bill-vendor" label="Pemasok" error={errors.contactId}>
            <Combobox id="bill-vendor" value={vendor} onChange={(option) => void chooseVendor(option)} search={searchVendors} placeholder="Pilih pemasok" invalid={!!errors.contactId}
              createLabel="Buat pemasok" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingVendor.current = resolve; setCreatingVendor(text) })} />
          </Field>
        </div>
        <Field id="bill-date" label="Tanggal" error={errors.date}>
          <Input id="bill-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="bill-due" label="Jatuh tempo" error={errors.dueDate} hint={dueTouched ? undefined : termsDays > 0 ? `Termin ${termsDays} hari.` : 'Tunai: jatuh tempo pada tanggal tagihan.'}>
          <Input id="bill-due" type="date" value={header.dueDate} aria-invalid={!!errors.dueDate} onChange={(event) => edit({ dueDate: event.target.value })} />
        </Field>
        <Field id="bill-vendor-reference" label="No. faktur pemasok" error={errors.vendorReference} hint="Nomor di faktur dari pemasok.">
          <Input id="bill-vendor-reference" value={header.vendorReference} maxLength={100} aria-invalid={!!errors.vendorReference} onChange={(event) => edit({ vendorReference: event.target.value })} />
        </Field>
        <Field id="bill-number" label="Nomor" error={errors.number} hint={bill ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="bill-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="bill-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <p className="text-xs text-muted-foreground">Barang persediaan masuk ke stok pada tanggal tagihan, di akun persediaan barangnya. Diskon dokumen mengurangi harga pokoknya.</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Field id="bill-notes" label="Catatan (opsional)" error={errors.notes}>
          <Textarea id="bill-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
        </Field>
        <TotalsPanel editor={editor} />
      </div>
    </FormPage>
    <QuickContactSheet kind="vendor" open={creatingVendor !== null} initialName={creatingVendor ?? ''}
      onCreated={(created) => { pendingVendor.current?.({ value: String(created.id), label: created.display_name }); pendingVendor.current = null }}
      onClose={() => { pendingVendor.current?.(null); pendingVendor.current = null; setCreatingVendor(null) }} />
    <DocumentDialogs editor={editor} />
    <ConfirmDialog open={twin !== null} onOpenChange={(open) => { if (!open) setTwin(null) }} confirmLabel="Tetap simpan" title="Nomor faktur pemasok sudah ada" description={twin?.message}
      onConfirm={() => { twin?.retry(); setTwin(null) }} />
  </>
}
