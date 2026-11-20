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
import { FormPage, type FormAction } from '@/ui/FormPage'
import { RequestError, request } from '@/ui/shared'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { Contact, ContactHit } from '@/features/contacts/contract'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { CreditNote, CreditNoteInput } from '../contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor, type EditorSource } from '@/features/items/app/document-editor'
import { printCreditNote } from './invoice-print'

type Header = { number: string; date: string; reference: string; notes: string; terms: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'form', string>>
const snapshot = (header: Header, customer: ComboboxOption | null, editor: string) => JSON.stringify([header, customer?.value, editor])

/** What a new credit note starts from when it copies a document: a credit note (a duplicate) or an invoice (a return of it). */
export type CreditNoteCopy = EditorSource & { number: string; contact_id: number; contact_name: string; reference: string; notes: string; terms: string }

/** The credit note form page: new (`copy` prefills a duplicate or an invoice's lines, `contact` a customer) or edit. */
export function CreditNoteForm({ note, copy, contact }: { note?: CreditNote; copy?: CreditNoteCopy; contact?: Contact }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = note ?? copy
  const editor = useDocumentEditor(source, 'sell', { restock: true })
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startCustomer: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const initialHeader: Header = { number: note?.number ?? '', date: note?.date ?? today, reference: source?.reference ?? '', notes: source?.notes ?? '', terms: source?.terms ?? '' }
  const [header, setHeader] = useState<Header>(initialHeader)
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState<string | null>(null)
  const pendingCustomer = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, customer, editor.snapshot()) !== saved
  const used = note ? note.applied_total + note.refunded_total : 0

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  async function save(after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!customer) { setErrors({ contactId: 'Pilih pelanggan.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: CreditNoteInput = { ...body, number: header.number, contactId: Number(customer.value), date: header.date, reference: header.reference, notes: header.notes, terms: header.terms, ...(note ? { version: note.version } : {}) }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { creditNote: result } = note
        ? await request<{ creditNote: CreditNote }>(`/api/credit-notes/${note.id}`, 'PUT', input)
        : await request<{ creditNote: CreditNote }>('/api/credit-notes', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      if (after === 'print') {
        try { await printCreditNote(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '', terms: '' }
        setHeader(fresh); setCustomer(null); editor.reset()
        setSaved(snapshot(fresh, null, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/credit-notes/new', { replace: true }))
      } else leave(() => navigate(`/app/credit-notes?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan nota kredit.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      if (editor.showError(field, message)) return
      if (field && ['number', 'date', 'reference', 'notes', 'terms', 'contactId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, { id: 'save-new', label: 'Simpan & buat baru' }, { id: 'save-print', label: 'Simpan & cetak' }]

  return <>
    <FormPage title={note ? `Ubah ${note.number}` : copy ? `Nota kredit dari ${copy.number}` : 'Nota kredit baru'}
      description="Mengurangi piutang pelanggan. Setelah disimpan, terapkan ke faktur atau kembalikan dananya dari halaman nota kredit."
      back={{ to: '/app/credit-notes', label: 'Nota kredit' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(note ? `/app/credit-notes?view=${note.id}` : '/app/credit-notes')}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : id === 'save-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      {used > 0 && <Alert><AlertCircle /><AlertDescription>Nota kredit ini sudah diterapkan atau dikembalikan sebesar {format(used)}: totalnya tidak boleh kurang dari itu, dan pelanggannya tidak bisa diganti.</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="credit-customer" label="Pelanggan" error={errors.contactId}>
            <Combobox id="credit-customer" value={customer} onChange={(option) => { setCustomer(option); setErrors((current) => ({ ...current, contactId: undefined })) }} search={searchCustomers} placeholder="Pilih pelanggan" invalid={!!errors.contactId} disabled={used > 0}
              createLabel="Buat pelanggan" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingCustomer.current = resolve; setCreatingCustomer(text) })} />
          </Field>
        </div>
        <Field id="credit-date" label="Tanggal" error={errors.date}>
          <Input id="credit-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="credit-number" label="Nomor" error={errors.number} hint={note ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="credit-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <Field id="credit-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="credit-reference" value={header.reference} maxLength={100} placeholder="Faktur yang diretur" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="credit-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="credit-notes" label="Catatan (opsional)" error={errors.notes}>
            <Textarea id="credit-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
          <Field id="credit-terms" label="Syarat dan ketentuan (opsional)" error={errors.terms}>
            <Textarea id="credit-terms" rows={3} maxLength={1000} value={header.terms} onChange={(event) => edit({ terms: event.target.value })} />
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
