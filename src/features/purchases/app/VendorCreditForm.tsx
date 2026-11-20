/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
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
import type { VendorCredit, VendorCreditInput } from '../contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor, type EditorSource } from '@/features/items/app/document-editor'

type Header = { number: string; date: string; reference: string; notes: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'form', string>>
const snapshot = (header: Header, vendor: ComboboxOption | null, editor: string) => JSON.stringify([header, vendor?.value, editor])

/** What a new credit note starts from when it copies a document: a credit note (a duplicate) or a bill (a return of it). */
export type VendorCreditCopy = EditorSource & { number: string; contact_id: number; contact_name: string; reference: string; notes: string }

/** The credit note form page: new (`copy` prefills a duplicate or a bill's lines, `contact` a vendor) or edit. */
export function VendorCreditForm({ note, copy, contact }: { note?: VendorCredit; copy?: VendorCreditCopy; contact?: Contact }) {
  const navigate = useNavigate()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = note ?? copy
  const editor = useDocumentEditor(source, 'buy', { restock: true, outbound: true })
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startVendor: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const initialHeader: Header = { number: note?.number ?? '', date: note?.date ?? today, reference: source?.reference ?? '', notes: source?.notes ?? '' }
  const [header, setHeader] = useState<Header>(initialHeader)
  const { setStockContext } = editor
  useEffect(() => setStockContext({ date: header.date, exclude: note ? `vendor_credit:${note.id}` : null }), [setStockContext, header.date, note])
  const [vendor, setVendor] = useState<ComboboxOption | null>(startVendor)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startVendor, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingVendor, setCreatingVendor] = useState<string | null>(null)
  const pendingVendor = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, vendor, editor.snapshot()) !== saved
  const used = note ? note.applied_total + note.refunded_total : 0

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  const searchVendors = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'vendor' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  async function save(after: 'view' | 'new', leave: (go: () => void) => void) {
    if (!vendor) { setErrors({ contactId: 'Pilih pemasok.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: VendorCreditInput = { ...body, number: header.number, contactId: Number(vendor.value), date: header.date, reference: header.reference, notes: header.notes, ...(note ? { version: note.version } : {}) }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { vendorCredit: result } = note
        ? await request<{ vendorCredit: VendorCredit }>(`/api/vendor-credits/${note.id}`, 'PUT', input)
        : await request<{ vendorCredit: VendorCredit }>('/api/vendor-credits', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '' }
        setHeader(fresh); setVendor(null); editor.reset()
        setSaved(snapshot(fresh, null, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/vendor-credits/new', { replace: true }))
      } else leave(() => navigate(`/app/vendor-credits?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan nota kredit pemasok.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      if (editor.showError(field, message)) return
      if (field && ['number', 'date', 'reference', 'notes', 'contactId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, { id: 'save-new', label: 'Simpan & buat baru' }]

  return <>
    <FormPage title={note ? `Ubah ${note.number}` : copy ? `Nota kredit pemasok dari ${copy.number}` : 'Nota kredit pemasok baru'}
      description="Mengurangi utang pemasok. Setelah disimpan, terapkan ke tagihan atau catat pengembalian dananya dari halaman nota kredit pemasok."
      back={{ to: '/app/vendor-credits', label: 'Nota kredit pemasok' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(note ? `/app/vendor-credits?view=${note.id}` : '/app/vendor-credits')}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      {used > 0 && <Alert><AlertCircle /><AlertDescription>Nota kredit pemasok ini sudah diterapkan atau dikembalikan sebesar {format(used)}: totalnya tidak boleh kurang dari itu, dan pemasoknya tidak bisa diganti.</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="credit-vendor" label="Pemasok" error={errors.contactId}>
            <Combobox id="credit-vendor" value={vendor} onChange={(option) => { setVendor(option); setErrors((current) => ({ ...current, contactId: undefined })) }} search={searchVendors} placeholder="Pilih pemasok" invalid={!!errors.contactId} disabled={used > 0}
              createLabel="Buat pemasok" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingVendor.current = resolve; setCreatingVendor(text) })} />
          </Field>
        </div>
        <Field id="credit-date" label="Tanggal" error={errors.date}>
          <Input id="credit-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="credit-number" label="Nomor" error={errors.number} hint={note ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="credit-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <Field id="credit-reference" label="No. nota kredit pemasok (opsional)" error={errors.reference}>
          <Input id="credit-reference" value={header.reference} maxLength={100} placeholder="Nomor di nota dari pemasok" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="credit-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="credit-notes" label="Catatan (opsional)" error={errors.notes}>
            <Textarea id="credit-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
        </div>
        <TotalsPanel editor={editor} />
      </div>
    </FormPage>
    <QuickContactSheet kind="vendor" open={creatingVendor !== null} initialName={creatingVendor ?? ''}
      onCreated={(created) => { pendingVendor.current?.({ value: String(created.id), label: created.display_name }); pendingVendor.current = null }}
      onClose={() => { pendingVendor.current?.(null); pendingVendor.current = null; setCreatingVendor(null) }} />
    <DocumentDialogs editor={editor} />
  </>
}
