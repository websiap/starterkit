/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Receipt, ReceiptInput } from '../contract'
import { DocumentDialogs, InclusiveSwitch, LinesSection, TotalsPanel, useDocumentEditor } from '@/features/items/app/document-editor'
import { printReceipt } from './invoice-print'

type Header = { number: string; date: string; reference: string; notes: string; terms: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'depositAccountId' | 'form', string>>
const snapshot = (header: Header, customer: ComboboxOption | null, deposit: ComboboxOption | null, editor: string) => JSON.stringify([header, customer?.value, deposit?.value, editor])

/** The sales receipt form page: new (`copy` prefills a duplicate, `contact` a customer) or edit. The customer is optional. */
export function ReceiptForm({ receipt, copy, contact }: { receipt?: Receipt; copy?: Receipt; contact?: Contact }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { format } = useMoney()
  const source = receipt ?? copy
  const editor = useDocumentEditor(source, 'sell', { outbound: true })
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const deposits = accounts.filter((account) => account.active && account.children === 0 && (account.type === 'cash' || account.type === 'bank'))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const defaultDeposit = deposits.find((account) => account.type === 'cash') ?? deposits[0]
  const today = books?.today ?? new Date().toISOString().slice(0, 10)

  const startCustomer: ComboboxOption | null = source?.contact_id != null ? { value: String(source.contact_id), label: source.contact_name ?? '' } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startDeposit: ComboboxOption | null = source ? (() => { const [code = '', ...name] = source.deposit_account_name.split(' '); return { value: String(source.deposit_account_id), label: name.join(' '), hint: code } })()
    : defaultDeposit ? accountOption(defaultDeposit) : null
  const initialHeader: Header = { number: receipt?.number ?? '', date: receipt?.date ?? today, reference: source?.reference ?? '', notes: source?.notes ?? '', terms: source?.terms ?? '' }

  const [header, setHeader] = useState<Header>(initialHeader)
  const { setStockContext } = editor
  useEffect(() => setStockContext({ date: header.date, exclude: receipt ? `sales_receipt:${receipt.id}` : null }), [setStockContext, header.date, receipt])
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  const [deposit, setDeposit] = useState<ComboboxOption | null>(startDeposit)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, startDeposit, editor.initialSnapshot()))
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState<string | null>(null)
  const pendingCustomer = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const dirty = snapshot(header, customer, deposit, editor.snapshot()) !== saved

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const searchDeposits = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return deposits.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).map(accountOption)
  }

  async function save(after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!deposit) { setErrors({ depositAccountId: 'Pilih rekening penerima.' }); return }
    const body = editor.body()
    if ('error' in body) return
    const input: ReceiptInput = { ...body, number: header.number, contactId: customer ? Number(customer.value) : null, date: header.date, depositAccountId: Number(deposit.value), reference: header.reference, notes: header.notes, terms: header.terms, ...(receipt ? { version: receipt.version } : {}) }
    setBusy(true); setErrors({}); editor.clearErrors()
    try {
      const { receipt: result } = receipt
        ? await request<{ receipt: Receipt }>(`/api/receipts/${receipt.id}`, 'PUT', input)
        : await request<{ receipt: Receipt }>('/api/receipts', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      if (after === 'print') {
        try { await printReceipt(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '', terms: '' }
        setHeader(fresh); setCustomer(null); editor.reset()
        setSaved(snapshot(fresh, null, deposit, JSON.stringify([false, 'percent', null, null, []])))
        leave(() => navigate('/app/receipts/new', { replace: true }))
      } else leave(() => navigate(`/app/receipts?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan kuitansi.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      if (editor.showError(field, message)) return
      if (field && ['number', 'date', 'reference', 'notes', 'terms', 'contactId', 'depositAccountId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, { id: 'save-new', label: 'Simpan & buat baru' }, { id: 'save-print', label: 'Simpan & cetak' }]

  return <>
    <FormPage title={receipt ? `Ubah ${receipt.number}` : copy ? `Duplikat ${copy.number}` : 'Kuitansi penjualan baru'}
      description="Penjualan yang dibayar langsung. Uang masuk ke kas atau bank; tidak ada piutang."
      back={{ to: '/app/receipts', label: 'Kuitansi' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(receipt ? `/app/receipts?view=${receipt.id}` : '/app/receipts')}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : id === 'save-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="receipt-customer" label="Pelanggan (opsional)" error={errors.contactId} hint="Kosongkan untuk pembeli umum.">
            <Combobox id="receipt-customer" value={customer} clearable onChange={(option) => { setCustomer(option); setErrors((current) => ({ ...current, contactId: undefined })) }} search={searchCustomers} placeholder="Pelanggan umum" invalid={!!errors.contactId}
              createLabel="Buat pelanggan" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingCustomer.current = resolve; setCreatingCustomer(text) })} />
          </Field>
        </div>
        <Field id="receipt-date" label="Tanggal" error={errors.date}>
          <Input id="receipt-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="receipt-number" label="Nomor" error={errors.number} hint={receipt ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="receipt-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="receipt-deposit" label="Diterima di" error={errors.depositAccountId} hint="Akun kas atau bank tempat uang masuk.">
            <Combobox id="receipt-deposit" value={deposit} onChange={(option) => { setDeposit(option); setErrors((current) => ({ ...current, depositAccountId: undefined })) }} search={searchDeposits} placeholder="Pilih akun kas atau bank" invalid={!!errors.depositAccountId} />
          </Field>
        </div>
        <Field id="receipt-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="receipt-reference" value={header.reference} maxLength={100} placeholder="No. struk kasir" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <InclusiveSwitch editor={editor} id="receipt-inclusive" />
      </div>
      <LinesSection editor={editor} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="receipt-notes" label="Catatan (opsional)" error={errors.notes}>
            <Textarea id="receipt-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
          <Field id="receipt-terms" label="Syarat dan ketentuan (opsional)" error={errors.terms}>
            <Textarea id="receipt-terms" rows={3} maxLength={1000} value={header.terms} onChange={(event) => edit({ terms: event.target.value })} />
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
