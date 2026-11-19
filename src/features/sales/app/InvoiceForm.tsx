/** @jsxImportSource react */
import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { LineEditor, type LineColumn, type LineRow } from '@/ui/line-editor/LineEditor'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { Contact, ContactHit } from '@/features/contacts/contract'
import { QuickItemSheet } from '@/features/items/app/QuickItemSheet'
import { useItemLookups } from '@/features/items/app/item-lookups'
import type { Item, ItemHit, TaxRate } from '@/features/items/contract'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import { addDays, documentTotals, type DiscountKind, type DocumentTotals } from '@/features/ledger/documents'
import type { Invoice, InvoiceInput } from '../contract'
import { formatPercent } from '../format'
import { printInvoice } from './invoice-print'
import { InvoiceStatusBadge } from './invoice-ui'

type Tax = { id: number; name: string; rate: number }
type Row = LineRow & { item: ComboboxOption | null; description: string; account: ComboboxOption | null; quantity: number | null; unitPrice: number | null; discountRate: number | null; tax: Tax | null }
type Header = { number: string; date: string; dueDate: string; reference: string; notes: string; terms: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'discountValue' | 'adjustment' | 'form' | 'lines', string>>

let nextKey = 0
const isEmpty = (row: Row) => !row.item && !row.description && !row.unitPrice
const snapshot = (header: Header, customer: ComboboxOption | null, flags: unknown[], rows: Row[]) =>
  JSON.stringify([header, customer?.value, flags, rows.filter((row) => !isEmpty(row)).map(({ item, description, account, quantity, unitPrice, discountRate, tax }) => [item?.value, description, account?.value, quantity, unitPrice, discountRate, tax?.id])])

/** The "code name" an item stores for its account, as an option. */
function accountFromName(id: number, text: string | null): ComboboxOption | null {
  if (!text) return null
  const [code = '', ...name] = text.split(' ')
  return { value: String(id), label: name.join(' ') || code, hint: code }
}

/**
 * The invoice form page: new (`invoice` undefined; `copy` prefills a duplicate, `contact` a customer) or edit.
 * "Simpan" posts, "Simpan draf" keeps it without entries. The totals shown are a preview computed with the
 * server's own rules (`documentTotals`); the server recomputes them when saving.
 */
export function InvoiceForm({ invoice, copy, contact }: { invoice?: Invoice; copy?: Invoice; contact?: Contact }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { decimals, format } = useMoney()
  const lookups = useItemLookups()
  const source = invoice ?? copy
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const defaultTax = lookups.taxes.find((tax) => tax.is_default && tax.active && tax.kind !== 'input')
  const taxOptions = lookups.taxes.filter((tax) => tax.active && tax.kind !== 'input')

  const makeRow = (): Row => ({
    key: `row-${++nextKey}`, item: null, description: '', quantity: 1000, unitPrice: null, discountRate: null,
    account: lookups.defaultSell ? accountOption(lookups.defaultSell) : null,
    tax: defaultTax ? { id: defaultTax.id, name: defaultTax.name, rate: defaultTax.rate } : null,
  })
  const rowsOf = (from: Invoice | undefined): Row[] => from ? from.lines.map((line) => ({
    key: `row-${++nextKey}`, item: line.item_id ? { value: String(line.item_id), label: line.item_name ?? line.description } : null, description: line.description,
    account: accountOption({ id: line.account_id, code: line.account_code, name: line.account_name, type: 'income' }), quantity: line.quantity, unitPrice: line.unit_price,
    discountRate: line.discount_rate || null, tax: line.tax_rate_id ? { id: line.tax_rate_id, name: line.tax_name ?? '', rate: line.tax_rate } : null,
  })) : []

  const startCustomer: ComboboxOption | null = source ? { value: String(source.contact_id), label: source.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startTerms = contact?.payment_terms_days ?? 0
  const startDate = invoice?.date ?? today
  const initialHeader: Header = {
    number: invoice?.number ?? '', date: startDate, dueDate: invoice?.due_date ?? addDays(startDate, startTerms),
    reference: source?.reference ?? '', notes: source?.notes ?? '', terms: source?.terms ?? '',
  }
  const initialFlags = [source?.prices_include_tax ?? false, source?.discount_kind ?? 'percent', source?.discount_value || null, source?.adjustment || null]

  const [header, setHeader] = useState<Header>(initialHeader)
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  // The due date follows the date and the customer's terms until it is typed by hand (always typed, when editing).
  const [termsDays, setTermsDays] = useState(startTerms)
  const [dueTouched, setDueTouched] = useState(!!invoice)
  const [inclusive, setInclusive] = useState(source?.prices_include_tax ?? false)
  const [discountKind, setDiscountKind] = useState<DiscountKind>(source?.discount_kind ?? 'percent')
  const [discountValue, setDiscountValue] = useState<number | null>(source?.discount_value || null)
  const [adjustment, setAdjustment] = useState<number | null>(source?.adjustment || null)
  const [rows, setRows] = useState<Row[]>(() => rowsOf(source))
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, initialFlags, rowsOf(source)))
  const [errors, setErrors] = useState<Errors>({})
  const [lineErrors, setLineErrors] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState<string | null>(null)
  const [creatingItem, setCreatingItem] = useState<string | null>(null)
  const pendingCustomer = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const pendingItem = useRef<((option: ComboboxOption | null) => void) | null>(null)

  const filled = rows.filter((row) => !isEmpty(row))
  const dirty = snapshot(header, customer, [inclusive, discountKind, discountValue, adjustment], rows) !== saved

  const preview: { totals: DocumentTotals } | { problem: string } = useMemo(() => {
    try {
      return { totals: documentTotals(filled.map((row) => ({ quantity: row.quantity ?? 0, unitPrice: row.unitPrice ?? 0, discountRate: row.discountRate ?? 0, taxRate: row.tax?.rate ?? 0 })),
        { inclusive, discountKind, discountValue: discountValue ?? 0, adjustment: adjustment ?? 0 }) }
    } catch (error) { return { problem: error instanceof RangeError ? error.message : 'Total tidak bisa dihitung.' } }
  }, [filled, inclusive, discountKind, discountValue, adjustment])
  const totals = 'totals' in preview ? preview.totals : null

  function edit(changes: Partial<Header>) {
    const next = { ...header, ...changes }
    if ('dueDate' in changes) setDueTouched(true)
    else if ('date' in changes && !dueTouched) next.dueDate = addDays(next.date, termsDays)
    setHeader(next)
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function patchRow(key: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
    setLineErrors((current) => { if (!current.has(key)) return current; const next = new Map(current); next.delete(key); return next })
  }

  function changeRows(next: Row[]) {
    setRows(next)
    if (lineErrors.size) {
      const changed = new Set(next.filter((row, i) => rows[i] !== row).map((row) => row.key))
      setLineErrors(new Map([...lineErrors].filter(([key]) => !changed.has(key))))
    }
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

  function fillFromItem(key: string, item: Item) {
    const tax = item.sell_tax_id ? lookups.taxes.find((candidate) => candidate.id === item.sell_tax_id) : undefined
    patchRow(key, {
      item: { value: String(item.id), label: item.name }, description: item.sell_description || item.name, unitPrice: item.sell_price,
      ...(item.sell_account_id ? { account: accountFromName(item.sell_account_id, item.sell_account_name) } : {}),
      ...(tax ? { tax: { id: tax.id, name: tax.name, rate: tax.rate } } : {}),
    })
  }

  async function chooseItem(key: string, option: ComboboxOption | null) {
    if (!option) return patchRow(key, { item: null })
    patchRow(key, { item: option })
    try { fillFromItem(key, await request<Item>(`/api/items/${option.value}`)) } catch { toast.error('Detail barang tidak bisa dimuat. Isi harga dan akun manual.') }
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const searchItems = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q, purpose: 'sell' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description, hint: format(hit.sell_price) }))
  const searchAccounts = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return lookups.income.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const searchTaxes = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return taxOptions.filter((tax: TaxRate) => !words || tax.name.toLowerCase().includes(words)).map((tax) => ({ value: String(tax.id), label: tax.name, hint: formatPercent(tax.rate) }))
  }

  const columns: LineColumn<Row>[] = [
    { id: 'item', header: 'Barang / jasa', width: 'minmax(12rem, 1.6fr)', wideOnCard: true, cell: (row) =>
      <Combobox value={row.item} onChange={(option) => void chooseItem(row.key, option)} search={searchItems} placeholder="Pilih (opsional)" aria-label="Barang atau jasa" clearable
        createLabel="Buat barang" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingItem.current = resolve; setCreatingItem(text) })} /> },
    { id: 'description', header: 'Uraian', width: 'minmax(12rem, 1.6fr)', wideOnCard: true, cell: (row, update) =>
      <Input value={row.description} maxLength={500} aria-label="Uraian" onChange={(event) => update({ description: event.target.value })} /> },
    { id: 'account', header: 'Akun pendapatan', width: 'minmax(11rem, 1.3fr)', wideOnCard: true, cell: (row, update) =>
      <Combobox value={row.account} onChange={(account) => update({ account })} search={searchAccounts} placeholder="Pilih akun" aria-label="Akun pendapatan" invalid={lineErrors.has(row.key) && !row.account} /> },
    { id: 'quantity', header: 'Jml', width: '6rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.quantity} decimals={3} trimZeros min={1} aria-label="Jumlah" onChange={(quantity) => update({ quantity })} /> },
    { id: 'unitPrice', header: 'Harga', width: '9rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.unitPrice} decimals={decimals} min={0} aria-label="Harga satuan" onChange={(unitPrice) => update({ unitPrice })} /> },
    { id: 'discount', header: 'Diskon', width: '5.5rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.discountRate} decimals={2} trimZeros min={0} max={10000} suffix="%" aria-label="Diskon baris" onChange={(discountRate) => update({ discountRate })} /> },
    { id: 'tax', header: 'Pajak', width: 'minmax(8rem, 1fr)', cell: (row, update) =>
      <Combobox value={row.tax ? { value: String(row.tax.id), label: row.tax.name, hint: formatPercent(row.tax.rate) } : null} clearable placeholder="Tanpa pajak" aria-label="Pajak" search={searchTaxes}
        onChange={(option) => { const tax = option ? lookups.taxes.find((candidate) => String(candidate.id) === option.value) : null; update({ tax: tax ? { id: tax.id, name: tax.name, rate: tax.rate } : null }) }} /> },
    { id: 'amount', header: 'Jumlah', width: '8.5rem', align: 'right', label: 'Jumlah', cell: (row) => {
      const index = filled.indexOf(row)
      return <div className="flex h-9 items-center justify-end text-sm tabular-nums">{totals && index >= 0 ? format(totals.amounts[index]!) : ''}</div>
    } },
  ]

  async function save(status: 'draft' | 'posted', after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!customer) { setErrors({ contactId: 'Pilih pelanggan.' }); return }
    if (filled.length === 0) { setErrors({ lines: 'Isi minimal satu baris.' }); return }
    const missing = filled.filter((row) => !row.account)
    if (missing.length) {
      setLineErrors(new Map(missing.map((row) => [row.key, 'Pilih akun.'])))
      setErrors({ lines: 'Pilih akun pendapatan di baris yang ditandai.' })
      return
    }
    const input: InvoiceInput = {
      number: header.number, contactId: Number(customer.value), date: header.date, dueDate: header.dueDate || null, reference: header.reference, notes: header.notes, terms: header.terms,
      status, pricesIncludeTax: inclusive, discountKind, discountValue: discountValue ?? 0, adjustment: adjustment ?? 0, ...(invoice ? { version: invoice.version } : {}),
      lines: filled.map((row) => ({ itemId: row.item ? Number(row.item.value) : null, description: row.description, accountId: Number(row.account!.value), quantity: row.quantity ?? 0, unitPrice: row.unitPrice ?? 0, discountRate: row.discountRate ?? 0, taxRateId: row.tax?.id ?? null })),
    }
    setBusy(true); setErrors({}); setLineErrors(new Map())
    try {
      const { invoice: result } = invoice
        ? await request<{ invoice: Invoice }>(`/api/invoices/${invoice.id}`, 'PUT', input)
        : await request<{ invoice: Invoice }>('/api/invoices', 'POST', input)
      toast.success(`${result.number} ${status === 'posted' ? 'disimpan' : 'disimpan sebagai draf'}.`)
      if (after === 'print') {
        try { await printInvoice(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, dueDate: addDays(header.date, 0), reference: '', notes: '', terms: '' }
        setHeader(fresh); setCustomer(null); setTermsDays(0); setDueTouched(false); setInclusive(false); setDiscountKind('percent'); setDiscountValue(null); setAdjustment(null); setRows([])
        setSaved(snapshot(fresh, null, [false, 'percent', null, null], []))
        leave(() => navigate('/app/invoices/new', { replace: true }))
      } else leave(() => navigate(`/app/invoices?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan faktur.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const line = field && /^lines\.(\d+)/.exec(field)
      if (line) {
        const row = filled[Number(line[1])]
        if (row) setLineErrors(new Map([[row.key, message]]))
        setErrors({ lines: `Baris ${Number(line[1]) + 1}: ${message}` })
      } else if (field && ['number', 'date', 'dueDate', 'reference', 'notes', 'terms', 'contactId', 'discountValue', 'adjustment', 'lines'].includes(field)) setErrors({ [field]: message })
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
    <FormPage title={invoice ? `Ubah ${invoice.number}` : copy ? `Duplikat ${copy.number}` : 'Faktur penjualan baru'}
      description="Penjualan secara kredit. Faktur yang disimpan menambah piutang pelanggan; draf belum dicatat di pembukuan."
      back={{ to: '/app/invoices', label: 'Faktur' }} dirty={dirty} busy={busy} actions={actions}
      status={invoice && <InvoiceStatusBadge invoice={invoice} />}
      onCancel={() => navigate(invoice ? `/app/invoices?view=${invoice.id}` : '/app/invoices')}
      onAction={(id, leave) => void save(id === 'draft' ? 'draft' : 'posted', id === 'post-new' ? 'new' : id === 'post-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="invoice-customer" label="Pelanggan" error={errors.contactId}>
            <Combobox id="invoice-customer" value={customer} onChange={(option) => void chooseCustomer(option)} search={searchCustomers} placeholder="Pilih pelanggan" invalid={!!errors.contactId}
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
        <div className="flex items-end gap-2 pb-2">
          <Switch id="invoice-inclusive" checked={inclusive} onCheckedChange={setInclusive} />
          <Label htmlFor="invoice-inclusive">Harga sudah termasuk pajak</Label>
        </div>
      </div>
      {/* w-0 min-w-full: the wide grid scrolls inside this box instead of stretching the whole page; relative and overflow-x-clip keep its screen-reader-only labels from widening it. */}
      <div className="relative w-0 min-w-full space-y-2 overflow-x-clip">
        <LineEditor rows={rows} onChange={changeRows} columns={columns} newRow={makeRow} minRows={3} invalid={new Set(lineErrors.keys())} />
        {errors.lines ? <p className="text-sm text-destructive">{errors.lines}</p> : <p className="text-xs text-muted-foreground">Tab pindah antar kolom, Enter turun satu baris, Ctrl/⌘+Backspace menghapus baris.</p>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field id="invoice-notes" label="Catatan untuk pelanggan (opsional)" error={errors.notes}>
            <Textarea id="invoice-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
          </Field>
          <Field id="invoice-terms" label="Syarat dan ketentuan (opsional)" error={errors.terms}>
            <Textarea id="invoice-terms" rows={3} maxLength={1000} value={header.terms} onChange={(event) => edit({ terms: event.target.value })} />
          </Field>
        </div>
        <div className="space-y-2 rounded-lg border p-4 text-sm">
          <Total label="Subtotal" value={totals ? format(totals.subtotal) : '—'} />
          <div className="grid grid-cols-[1fr_auto] items-center gap-x-4">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Diskon</span>
              <Select value={discountKind} onValueChange={(next) => { setDiscountKind(next as DiscountKind); setDiscountValue(null) }}>
                <SelectTrigger size="sm" className="w-20" aria-label="Jenis diskon"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="percent">%</SelectItem><SelectItem value="amount">Rp</SelectItem></SelectContent>
              </Select>
              <NumberInput className="w-32" value={discountValue} decimals={discountKind === 'percent' ? 2 : decimals} trimZeros={discountKind === 'percent'} min={0} max={discountKind === 'percent' ? 10000 : undefined}
                aria-label="Diskon dokumen" aria-invalid={!!errors.discountValue} onChange={(value) => { setDiscountValue(value); setErrors((current) => ({ ...current, discountValue: undefined })) }} />
            </div>
            <span className="text-right tabular-nums">{totals && totals.discountTotal > 0 ? `−${format(totals.discountTotal)}` : '—'}</span>
            {errors.discountValue && <p className="col-span-2 text-xs text-destructive">{errors.discountValue}</p>}
          </div>
          {totals && totals.groups.length > 0 && <Total label={inclusive ? 'Dasar pengenaan pajak (di luar pajak)' : 'Dasar pengenaan pajak'} value={format(totals.netTotal)} />}
          {totals?.groups.map((group) => <Total key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
          <div className="grid grid-cols-[1fr_auto] items-center gap-x-4">
            <span className="text-muted-foreground">Penyesuaian</span>
            <NumberInput className="w-40" value={adjustment} decimals={decimals} aria-label="Penyesuaian" aria-invalid={!!errors.adjustment} onChange={(value) => { setAdjustment(value); setErrors((current) => ({ ...current, adjustment: undefined })) }} />
            {errors.adjustment && <p className="col-span-2 text-xs text-destructive">{errors.adjustment}</p>}
          </div>
          <div className={cn('border-t pt-2', !totals && 'text-destructive')}>
            {totals ? <Total label="Total" value={format(totals.total)} strong /> : <p>{'problem' in preview ? preview.problem : ''}</p>}
          </div>
        </div>
      </div>
    </FormPage>
    <QuickContactSheet kind="customer" open={creatingCustomer !== null} initialName={creatingCustomer ?? ''}
      onCreated={(created) => { pendingCustomer.current?.({ value: String(created.id), label: created.display_name }); pendingCustomer.current = null }}
      onClose={() => { pendingCustomer.current?.(null); pendingCustomer.current = null; setCreatingCustomer(null) }} />
    <QuickItemSheet open={creatingItem !== null} initialName={creatingItem ?? ''}
      onCreated={(created) => { pendingItem.current?.({ value: String(created.id), label: created.name }); pendingItem.current = null }}
      onClose={() => { pendingItem.current?.(null); pendingItem.current = null; setCreatingItem(null) }} />
  </>
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex items-center justify-between gap-4', strong && 'text-base font-semibold')}>
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
}
