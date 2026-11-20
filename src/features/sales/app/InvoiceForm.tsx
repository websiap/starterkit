/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { RequestError, request } from '@/ui/shared'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { Contact, ContactHit } from '@/features/contacts/contract'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import { addDays } from '@/features/ledger/documents'
import type { Invoice, InvoiceInput } from '../contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor, type EditorSource } from '@/features/items/app/document-editor'
import { printInvoice } from './invoice-print'
import { InvoiceStatusBadge } from './invoice-ui'

type Header = { number: string; date: string; dueDate: string; reference: string; notes: string; terms: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'form', string>>

/** What a new invoice starts from when it copies another document: an invoice (a duplicate) or an estimate (`estimateId`). */
export type InvoiceCopy = EditorSource & { number: string; contact_id: number; contact_name: string; reference: string; notes: string; terms: string }

const snapshot = (header: Header, customer: ComboboxOption | null, editor: string) => JSON.stringify([header, customer?.value, editor])

/**
 * The invoice form page: new (`invoice` undefined; `copy` prefills a duplicate or an estimate's lines, `contact` a
 * customer) or edit. "Simpan" posts, "Simpan draf" keeps it without entries. With `estimateId` the new invoice
 * marks that estimate converted when it is saved.
 */
export function InvoiceForm({ invoice, copy, contact, estimateId }: { invoice?: Invoice; copy?: InvoiceCopy; contact?: Contact; estimateId?: number }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = invoice ?? copy
  const editor = useDocumentEditor(source, 'sell', { outbound: true })
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startCustomer: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startTerms = contact?.payment_terms_days ?? 0
  const startDate = invoice?.date ?? today
  const initialHeader: Header = {
    number: invoice?.number ?? '', date: startDate, dueDate: invoice?.due_date ?? addDays(startDate, startTerms),
    reference: source?.reference ?? '', notes: source?.notes ?? '', terms: source?.terms ?? '',
  }

  const [header, setHeader] = useState<Header>(initialHeader)
  const { setStockContext } = editor
  useEffect(() => setStockContext({ date: header.date, exclude: invoice ? `invoice:${invoice.id}` : null }), [setStockContext, header.date, invoice])
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  // The due date follows the date and the customer's terms until it is typed by hand (always typed, when editing).
  const [termsDays, setTermsDays] = useState(startTerms)
  const [dueTouched, setDueTouched] = useState(!!invoice)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState<string | null>(null)
  const pendingCustomer = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, customer, editor.snapshot()) !== saved

  function edit(changes: Partial<Header>) {
    const next = { ...header, ...changes }
    if ('dueDate' in changes) setDueTouched(true)
    else if ('date' in changes && !dueTouched) next.dueDate = addDays(next.date, termsDays)
    setHeader(next)
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  async function chooseCustomer(option: ComboboxOption | null) {
    setCustomer(option)
    setErrors((current) => ({ ...current, contactId: undefined }))
    if (!option) return
    try {
      const chosen = await request<Contact>(`/api/contacts/${option.value}`)
      setTermsDays(chosen.payment_terms_days)
      if (!dueTouched) setHeader((current) => ({ ...current, dueDate: addDays(current.date, chosen.payment_terms_days) }))
    } catch { /* the due date keeps its value; saving checks the customer again */ }
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  async function save(status: 'draft' | 'posted', after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!customer) { setErrors({ contactId: 'Pilih pelanggan.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: InvoiceInput = {
      ...body, number: header.number, contactId: Number(customer.value), date: header.date, dueDate: header.dueDate || null, reference: header.reference, notes: header.notes, terms: header.terms,
      status, ...(invoice ? { version: invoice.version } : {}), ...(estimateId !== undefined && !invoice ? { estimateId } : {}),
    }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { invoice: result } = invoice
        ? await request<{ invoice: Invoice }>(`/api/invoices/${invoice.id}`, 'PUT', input)
        : await request<{ invoice: Invoice }>('/api/invoices', 'POST', input)
      toast.success(`${result.number} ${status === 'posted' ? 'disimpan' : 'disimpan sebagai draf'}.`)
      if (estimateId !== undefined) void queryClient.invalidateQueries({ queryKey: [`/api/estimates/${estimateId}`] })
      if (after === 'print') {
        try { await printInvoice(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, dueDate: addDays(header.date, 0), reference: '', notes: '', terms: '' }
        setHeader(fresh); setCustomer(null); setTermsDays(0); setDueTouched(false); editor.reset()
        setSaved(snapshot(fresh, null, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/invoices/new', { replace: true }))
      } else leave(() => navigate(`/app/invoices?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan faktur.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      if (editor.showError(field, message)) return
      if (field && ['number', 'date', 'dueDate', 'reference', 'notes', 'terms', 'contactId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const postedAlready = !!invoice && invoice.status !== 'draft'
  const actions: FormAction[] = [
    { id: 'post', label: 'Simpan', primary: true },
    { id: 'draft', label: postedAlready ? 'Jadikan draf' : 'Simpan draf', secondary: true, disabled: postedAlready && !!invoice && invoice.paid_total + invoice.credited_total + invoice.written_off_total > 0 },
    { id: 'post-new', label: 'Simpan & buat baru' },
    { id: 'post-print', label: 'Simpan & cetak' },
  ]

  return <>
    <FormPage title={invoice ? `Ubah ${invoice.number}` : estimateId !== undefined && copy ? `Faktur dari ${copy.number}` : copy ? `Duplikat ${copy.number}` : 'Faktur penjualan baru'}
      description="Penjualan secara kredit. Faktur yang disimpan menambah piutang pelanggan; draf belum dicatat di pembukuan."
      back={{ to: '/app/invoices', label: 'Faktur' }} dirty={dirty} busy={busy} actions={actions}
      status={invoice && <InvoiceStatusBadge invoice={invoice} />}
      onCancel={() => navigate(invoice ? `/app/invoices?view=${invoice.id}` : '/app/invoices')}
      onAction={(id, leave) => void save(id === 'draft' ? 'draft' : 'posted', id === 'post-new' ? 'new' : id === 'post-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="invoice-customer" label="Pelanggan" error={errors.contactId}>
            <Combobox id="invoice-customer" value={customer} onChange={(option) => void chooseCustomer(option)} search={searchCustomers} placeholder="Pilih pelanggan" invalid={!!errors.contactId} disabled={estimateId !== undefined && !invoice}
              createLabel="Buat pelanggan" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingCustomer.current = resolve; setCreatingCustomer(text) })} />
          </Field>
        </div>
        <Field id="invoice-date" label="Tanggal" error={errors.date}>
          <Input id="invoice-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="invoice-due" label="Jatuh tempo" error={errors.dueDate} hint={dueTouched ? undefined : termsDays > 0 ? `Termin ${termsDays} hari.` : 'Tunai: jatuh tempo pada tanggal faktur.'}>
          <Input id="invoice-due" type="date" value={header.dueDate} aria-invalid={!!errors.dueDate} onChange={(event) => edit({ dueDate: event.target.value })} />
        </Field>
        <Field id="invoice-number" label="Nomor" error={errors.number} hint={invoice ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="invoice-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <Field id="invoice-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="invoice-reference" value={header.reference} maxLength={100} placeholder="No. PO pelanggan" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="invoice-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="invoice-notes" label="Catatan untuk pelanggan (opsional)" error={errors.notes}>
            <Textarea id="invoice-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
          <Field id="invoice-terms" label="Syarat dan ketentuan (opsional)" error={errors.terms}>
            <Textarea id="invoice-terms" rows={3} maxLength={1000} value={header.terms} onChange={(event) => edit({ terms: event.target.value })} />
          </Field>
        </div>
        <TotalsPanel editor={editor} />
      </div>
    </FormPage>
    <QuickContactSheet kind="customer" open={creatingCustomer !== null} initialName={creatingCustomer ?? ''}
      onCreated={(created) => { pendingCustomer.current?.({ value: String(created.id), label: created.display_name }); pendingCustomer.current = null }}
      onClose={() => { pendingCustomer.current?.(null); pendingCustomer.current = null; setCreatingCustomer(null) }} />
    <DocumentDialogs editor={editor} />
  </>
}
