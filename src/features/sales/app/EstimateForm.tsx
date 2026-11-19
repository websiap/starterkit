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
import { addDays } from '@/features/ledger/documents'
import { ESTIMATE_VALID_DAYS, type Estimate, type EstimateInput } from '../contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor } from '@/features/items/app/document-editor'
import { EstimateStatusBadge } from './estimate-ui'
import { printEstimate } from './invoice-print'

type Header = { number: string; date: string; expiryDate: string; reference: string; notes: string; terms: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'form', string>>
const snapshot = (header: Header, customer: ComboboxOption | null, editor: string) => JSON.stringify([header, customer?.value, editor])

/** The estimate form page: new (`copy` prefills a duplicate, `contact` a customer) or edit. Saving never changes the status. */
export function EstimateForm({ estimate, copy, contact }: { estimate?: Estimate; copy?: Estimate; contact?: Contact }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = estimate ?? copy
  const editor = useDocumentEditor(source)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startCustomer: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startDate = estimate?.date ?? today
  const initialHeader: Header = {
    number: estimate?.number ?? '', date: startDate, expiryDate: estimate?.expiry_date ?? addDays(startDate, ESTIMATE_VALID_DAYS),
    reference: source?.reference ?? '', notes: source?.notes ?? '', terms: source?.terms ?? '',
  }
  const [header, setHeader] = useState<Header>(initialHeader)
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  // The expiry date follows the date (30 days) until it is typed by hand (always typed, when editing).
  const [expiryTouched, setExpiryTouched] = useState(!!estimate)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState<string | null>(null)
  const pendingCustomer = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, customer, editor.snapshot()) !== saved

  function edit(changes: Partial<Header>) {
    const next = { ...header, ...changes }
    if ('expiryDate' in changes) setExpiryTouched(true)
    else if ('date' in changes && !expiryTouched) next.expiryDate = addDays(next.date, ESTIMATE_VALID_DAYS)
    setHeader(next)
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  async function save(after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!customer) { setErrors({ contactId: 'Pilih pelanggan.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: EstimateInput = { ...body, number: header.number, contactId: Number(customer.value), date: header.date, expiryDate: header.expiryDate || null, reference: header.reference, notes: header.notes, terms: header.terms, ...(estimate ? { version: estimate.version } : {}) }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { estimate: result } = estimate
        ? await request<{ estimate: Estimate }>(`/api/estimates/${estimate.id}`, 'PUT', input)
        : await request<{ estimate: Estimate }>('/api/estimates', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      if (after === 'print') {
        try { await printEstimate(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, expiryDate: addDays(header.date, ESTIMATE_VALID_DAYS), reference: '', notes: '', terms: '' }
        setHeader(fresh); setCustomer(null); setExpiryTouched(false); editor.reset()
        setSaved(snapshot(fresh, null, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/estimates/new', { replace: true }))
      } else leave(() => navigate(`/app/estimates?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan penawaran.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      if (editor.showError(field, message)) return
      if (field && ['number', 'date', 'expiryDate', 'reference', 'notes', 'terms', 'contactId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, { id: 'save-new', label: 'Simpan & buat baru' }, { id: 'save-print', label: 'Simpan & cetak' }]

  return <>
    <FormPage title={estimate ? `Ubah ${estimate.number}` : copy ? `Duplikat ${copy.number}` : 'Penawaran baru'}
      description="Penawaran harga untuk pelanggan. Tidak masuk pembukuan sampai dijadikan faktur."
      back={{ to: '/app/estimates', label: 'Penawaran' }} dirty={dirty} busy={busy} actions={actions}
      status={estimate && <EstimateStatusBadge estimate={estimate} />}
      onCancel={() => navigate(estimate ? `/app/estimates?view=${estimate.id}` : '/app/estimates')}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : id === 'save-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="estimate-customer" label="Pelanggan" error={errors.contactId}>
            <Combobox id="estimate-customer" value={customer} onChange={(option) => { setCustomer(option); setErrors((current) => ({ ...current, contactId: undefined })) }} search={searchCustomers} placeholder="Pilih pelanggan" invalid={!!errors.contactId}
              createLabel="Buat pelanggan" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingCustomer.current = resolve; setCreatingCustomer(text) })} />
          </Field>
        </div>
        <Field id="estimate-date" label="Tanggal" error={errors.date}>
          <Input id="estimate-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="estimate-expiry" label="Berlaku sampai" error={errors.expiryDate} hint={expiryTouched ? undefined : `${ESTIMATE_VALID_DAYS} hari dari tanggal penawaran.`}>
          <Input id="estimate-expiry" type="date" value={header.expiryDate} aria-invalid={!!errors.expiryDate} onChange={(event) => edit({ expiryDate: event.target.value })} />
        </Field>
        <Field id="estimate-number" label="Nomor" error={errors.number} hint={estimate ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="estimate-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <Field id="estimate-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="estimate-reference" value={header.reference} maxLength={100} placeholder="No. permintaan" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="estimate-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="estimate-notes" label="Catatan untuk pelanggan (opsional)" error={errors.notes}>
            <Textarea id="estimate-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
          <Field id="estimate-terms" label="Syarat dan ketentuan (opsional)" error={errors.terms}>
            <Textarea id="estimate-terms" rows={3} maxLength={1000} value={header.terms} onChange={(event) => edit({ terms: event.target.value })} />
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
