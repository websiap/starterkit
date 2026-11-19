/** @jsxImportSource react */
// The expense form page: a quick form (date, paid from, payee, lines) that posts at once. Lines can be pasted from a
// sheet (akun, uraian, jumlah, pajak). The totals are a preview computed with the server's own rules.
import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { LineEditor, type LineColumn, type LineRow, type PasteTarget } from '@/ui/line-editor/LineEditor'
import { NumberInput } from '@/ui/NumberInput'
import { parseNumber } from '@/ui/number'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { ContactHit } from '@/features/contacts/contract'
import { useItemLookups } from '@/features/items/app/item-lookups'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import { formatPercent } from '@/features/ledger/document-format'
import { documentTotals } from '@/features/ledger/documents'
import type { Expense, ExpenseInput } from '../contract'
import { printExpense } from './bill-print'

type Tax = { id: number; name: string; rate: number }
type Row = LineRow & { account: ComboboxOption | null; description: string; amount: number | null; tax: Tax | null }
type Header = { number: string; date: string; reference: string; notes: string }
type Errors = Partial<Record<keyof Header | 'paymentAccountId' | 'lines' | 'form', string>>

let nextKey = 0
// A row with no description and no amount is blank, whatever default account it starts with (as in the invoice editor).
const isEmpty = (row: Row) => !row.description && !row.amount
const lineSnapshot = (rows: Row[]) => rows.filter((row) => !isEmpty(row)).map((row) => [row.account?.value, row.description, row.amount, row.tax?.id])
const snapshot = (header: Header, paidFrom: ComboboxOption | null, payee: ComboboxOption | null, inclusive: boolean, rows: Row[]) => JSON.stringify([header, paidFrom?.value, payee?.value, inclusive, lineSnapshot(rows)])

/** What a new expense starts from when it duplicates another. */
export type ExpenseCopy = Expense

/** The expense form page: new (`copy` prefills a duplicate, `payee` a vendor) or edit. "Simpan" posts at once. */
export function ExpenseForm({ expense, copy, payee: payeeContact }: { expense?: Expense; copy?: ExpenseCopy; payee?: { id: number; display_name: string } }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { decimals, format } = useMoney()
  const lookups = useItemLookups()
  const source = expense ?? copy
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const accounts = useMemo(() => lookups.cost, [lookups.cost])
  const taxChoices = lookups.taxes.filter((tax) => tax.active && tax.kind !== 'output')
  const everyAccount = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const cashAccounts = everyAccount.filter((account) => account.active && account.children === 0 && (account.type === 'cash' || account.type === 'bank'))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const defaultCash = cashAccounts.find((account) => account.type === 'cash') ?? cashAccounts[0]

  const newRow = (): Row => ({ key: `row-${++nextKey}`, account: lookups.defaultCost ? accountOption(lookups.defaultCost) : null, description: '', amount: null, tax: null })
  const rowsOf = (from: Expense | undefined): Row[] => from ? from.lines.map((line) => ({
    key: `row-${++nextKey}`, account: accountOption({ id: line.account_id, code: line.account_code, name: line.account_name, type: 'expense' }), description: line.description, amount: line.amount,
    tax: line.tax_rate_id ? { id: line.tax_rate_id, name: line.tax_name ?? '', rate: line.tax_rate } : null,
  })) : []

  const startPaidFrom: ComboboxOption | null = source ? (() => { const [code = '', ...name] = source.payment_account_name.split(' '); return { value: String(source.payment_account_id), label: name.join(' '), hint: code } })()
    : defaultCash ? accountOption(defaultCash) : null
  const startPayee: ComboboxOption | null = source?.contact_id ? { value: String(source.contact_id), label: source.contact_name ?? '' } : payeeContact ? { value: String(payeeContact.id), label: payeeContact.display_name } : null
  const initialHeader: Header = { number: expense?.number ?? '', date: expense?.date ?? today, reference: source?.reference ?? '', notes: source?.notes ?? '' }

  const [header, setHeader] = useState<Header>(initialHeader)
  const [paidFrom, setPaidFrom] = useState<ComboboxOption | null>(startPaidFrom)
  const [payee, setPayee] = useState<ComboboxOption | null>(startPayee)
  const [inclusive, setInclusive] = useState(source?.prices_include_tax ?? false)
  const [rows, setRows] = useState<Row[]>(() => rowsOf(source))
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startPaidFrom, startPayee, source?.prices_include_tax ?? false, rowsOf(source)))
  const [errors, setErrors] = useState<Errors>({})
  const [lineErrors, setLineErrors] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState(false)
  const [creatingPayee, setCreatingPayee] = useState<string | null>(null)
  const pendingPayee = useRef<((option: ComboboxOption | null) => void) | null>(null)
  const filled = rows.filter((row) => !isEmpty(row))
  const dirty = snapshot(header, paidFrom, payee, inclusive, rows) !== saved

  const preview = useMemo(() => {
    try { return documentTotals(filled.map((row) => ({ quantity: 1000, unitPrice: row.amount ?? 0, discountRate: 0, taxRate: row.tax?.rate ?? 0 })), { inclusive, discountKind: 'percent', discountValue: 0, adjustment: 0 }) } catch { return null }
  }, [filled, inclusive])

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function changeRows(next: Row[]) {
    setRows(next)
    setErrors((current) => ({ ...current, lines: undefined }))
    if (lineErrors.size) {
      const changed = new Set(next.filter((row, i) => rows[i] !== row).map((row) => row.key))
      setLineErrors(new Map([...lineErrors].filter(([key]) => !changed.has(key))))
    }
  }

  const findAccount = (text: string) => {
    const word = text.trim().toLowerCase()
    return accounts.find((account) => account.code.toLowerCase() === word) ?? accounts.find((account) => account.name.toLowerCase() === word) ?? accounts.find((account) => `${account.code} ${account.name}`.toLowerCase() === word)
  }
  const findTax = (text: string) => {
    const word = text.trim().toLowerCase()
    return word ? taxChoices.find((tax) => tax.code.toLowerCase() === word || tax.name.toLowerCase() === word) : undefined
  }

  function pasteRows(cells: string[][], at: PasteTarget) {
    const next = [...rows]
    const unknown: string[] = []
    cells.forEach((values, offset) => {
      const index = at.row + offset
      const row = { ...(next[index] ?? newRow()) }
      values.forEach((text, i) => {
        const column = at.column + i
        if (column === 0 && text.trim()) {
          const account = findAccount(text)
          if (account) row.account = accountOption(account)
          else unknown.push(text.trim())
        }
        if (column === 1) row.description = text.trim()
        if (column === 2) { const parsed = parseNumber(text, { decimals }); if (parsed.ok) row.amount = parsed.value && parsed.value > 0 ? parsed.value : null }
        if (column === 3) { const tax = findTax(text); row.tax = tax ? { id: tax.id, name: tax.name, rate: tax.rate } : null; if (text.trim() && !tax) unknown.push(text.trim()) }
      })
      next[index] = row
    })
    changeRows(next)
    if (unknown.length) toast.warning(`Tidak ditemukan: ${[...new Set(unknown)].slice(0, 5).join(', ')}. Pilih manual di baris itu.`)
  }

  const searchAccounts = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return accounts.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const searchTaxes = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return taxChoices.filter((tax) => !words || tax.name.toLowerCase().includes(words)).map((tax) => ({ value: String(tax.id), label: tax.name, hint: formatPercent(tax.rate) }))
  }
  const searchPaidFrom = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return cashAccounts.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).map(accountOption)
  }
  const searchPayees = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'vendor' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

  const columns: LineColumn<Row>[] = [
    { id: 'account', header: 'Akun biaya', width: 'minmax(13rem, 1.6fr)', wideOnCard: true, cell: (row, update) =>
      <Combobox value={row.account} onChange={(account) => update({ account })} search={searchAccounts} placeholder="Pilih akun" aria-label="Akun biaya" invalid={lineErrors.has(row.key) && !row.account} /> },
    { id: 'description', header: 'Uraian', width: 'minmax(12rem, 1.6fr)', wideOnCard: true, cell: (row, update) =>
      <Input value={row.description} maxLength={500} aria-label="Uraian" onChange={(event) => update({ description: event.target.value })} /> },
    { id: 'amount', header: 'Jumlah', width: '9.5rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.amount} decimals={decimals} min={0} aria-label="Jumlah" onChange={(amount) => update({ amount })} /> },
    { id: 'tax', header: 'Pajak', width: 'minmax(8rem, 1fr)', cell: (row, update) =>
      <Combobox value={row.tax ? { value: String(row.tax.id), label: row.tax.name, hint: formatPercent(row.tax.rate) } : null} clearable placeholder="Tanpa pajak" aria-label="Pajak" search={searchTaxes}
        onChange={(option) => { const tax = option ? lookups.taxes.find((candidate) => String(candidate.id) === option.value) : null; update({ tax: tax ? { id: tax.id, name: tax.name, rate: tax.rate } : null }) }} /> },
  ]

  async function save(after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    if (!paidFrom) { setErrors({ paymentAccountId: 'Pilih rekening pembayaran.' }); return }
    if (filled.length === 0) { setErrors({ lines: 'Isi minimal satu baris.' }); return }
    const missing = filled.filter((row) => !row.account || !row.amount)
    if (missing.length) {
      setLineErrors(new Map(missing.map((row) => [row.key, 'Lengkapi akun dan jumlah.'])))
      setErrors({ lines: 'Lengkapi akun dan jumlah di baris yang ditandai.' })
      return
    }
    const input: ExpenseInput = {
      ...header, paymentAccountId: Number(paidFrom.value), contactId: payee ? Number(payee.value) : null, pricesIncludeTax: inclusive, ...(expense ? { version: expense.version } : {}),
      lines: filled.map((row) => ({ accountId: Number(row.account!.value), description: row.description, amount: row.amount!, taxRateId: row.tax?.id ?? null })),
    }
    setBusy(true); setErrors({}); setLineErrors(new Map())
    try {
      const { expense: result } = expense
        ? await request<{ expense: Expense }>(`/api/expenses/${expense.id}`, 'PUT', input)
        : await request<{ expense: Expense }>('/api/expenses', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      if (after === 'print') {
        try { await printExpense(queryClient, result, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '' }
        setHeader(fresh); setPayee(null); setInclusive(false); setRows([])
        setSaved(snapshot(fresh, paidFrom, null, false, []))
        leave(() => navigate('/app/expenses/new', { replace: true }))
      } else leave(() => navigate(`/app/expenses?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan pengeluaran.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const line = field && /^lines\.(\d+)/.exec(field)
      if (line) {
        const row = filled[Number(line[1])]
        if (row) setLineErrors(new Map([[row.key, message]]))
        setErrors({ lines: `Baris ${Number(line[1]) + 1}: ${message}` })
      } else if (field && ['number', 'date', 'reference', 'notes', 'paymentAccountId', 'lines'].includes(field)) setErrors({ [field]: message })
      else if (field === 'contactId') setErrors({ form: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, { id: 'save-new', label: 'Simpan & buat baru' }, { id: 'save-print', label: 'Simpan & cetak' }]

  return <>
    <FormPage title={expense ? `Ubah ${expense.number}` : copy ? `Duplikat ${copy.number}` : 'Pengeluaran baru'}
      description="Biaya yang dibayar langsung dari kas atau bank. Langsung dicatat di pembukuan; tidak ada utang yang tersisa."
      back={{ to: '/app/expenses', label: 'Pengeluaran' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(expense ? `/app/expenses?view=${expense.id}` : '/app/expenses')}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : id === 'save-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="expense-date" label="Tanggal" error={errors.date}>
          <Input id="expense-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <div className="sm:col-span-1 lg:col-span-2">
          <Field id="expense-paid-from" label="Dibayar dari" error={errors.paymentAccountId} hint="Akun kas atau bank tempat uang keluar.">
            <Combobox id="expense-paid-from" value={paidFrom} onChange={(option) => { setPaidFrom(option); setErrors((current) => ({ ...current, paymentAccountId: undefined })) }} search={searchPaidFrom} placeholder="Pilih akun kas atau bank" invalid={!!errors.paymentAccountId} />
          </Field>
        </div>
        <Field id="expense-number" label="Nomor" error={errors.number} hint={expense ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="expense-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="expense-payee" label="Penerima (opsional)" hint="Pemasok yang dibayar, bila perlu dicatat.">
            <Combobox id="expense-payee" value={payee} onChange={setPayee} search={searchPayees} placeholder="Tanpa penerima" clearable
              createLabel="Buat pemasok" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingPayee.current = resolve; setCreatingPayee(text) })} />
          </Field>
        </div>
        <Field id="expense-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="expense-reference" value={header.reference} maxLength={100} placeholder="No. struk, bukti" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <div className="flex items-end gap-2 pb-2">
          <Switch id="expense-inclusive" checked={inclusive} onCheckedChange={setInclusive} />
          <Label htmlFor="expense-inclusive">Jumlah sudah termasuk pajak</Label>
        </div>
      </div>
      <div className="relative w-0 min-w-full space-y-2 overflow-x-clip">
        <LineEditor rows={rows} onChange={changeRows} columns={columns} newRow={newRow} minRows={3} onPasteRows={pasteRows} invalid={new Set(lineErrors.keys())} />
        {errors.lines ? <p className="text-sm text-destructive">{errors.lines}</p> : <p className="text-xs text-muted-foreground">Tempel dari spreadsheet: akun, uraian, jumlah, pajak. Tab pindah antar kolom, Enter turun satu baris.</p>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Field id="expense-notes" label="Catatan (opsional)" error={errors.notes}>
          <Textarea id="expense-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
        </Field>
        <div className="space-y-2 rounded-lg border p-4 text-sm">
          {preview ? <>
            {preview.groups.length > 0 && <Total label={inclusive ? 'Dasar pengenaan pajak (di luar pajak)' : 'Dasar pengenaan pajak'} value={format(preview.netTotal)} />}
            {preview.groups.map((group) => <Total key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
            <div className="border-t pt-2"><Total label="Total dibayar" value={format(preview.total)} strong /></div>
          </> : <p className="text-destructive">Total tidak bisa dihitung.</p>}
        </div>
      </div>
    </FormPage>
    <QuickContactSheet kind="vendor" open={creatingPayee !== null} initialName={creatingPayee ?? ''}
      onCreated={(created) => { pendingPayee.current?.({ value: String(created.id), label: created.display_name }); pendingPayee.current = null }}
      onClose={() => { pendingPayee.current?.(null); pendingPayee.current = null; setCreatingPayee(null) }} />
  </>
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex items-center justify-between gap-4', strong && 'text-base font-semibold')}>
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
}
