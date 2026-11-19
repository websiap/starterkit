/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { QuickContactSheet } from '@/features/contacts/app/QuickContactSheet'
import type { Contact, ContactHit } from '@/features/contacts/contract'
import { accountOption } from '@/features/ledger/app/account-picker'
import { BankFeeFields, useBankFee } from '@/features/ledger/app/BankFee'
import { returnWithSource, type FormPrefill } from '@/features/ledger/app/form-prefill'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Invoice, OpenItems, Payment } from '../contract'
import type { PaymentInput } from '../contract'

type Header = { number: string; date: string; reference: string; notes: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'depositAccountId' | 'amount' | 'fee' | 'feeAccountId' | 'allocations' | 'form', string>>
/** Allocation keys: `opening` or `inv:<id>`. */
const OPENING = 'opening'
const keyOf = (invoiceId: number | null) => (invoiceId === null ? OPENING : `inv:${invoiceId}`)

const snapshot = (header: Header, customer: ComboboxOption | null, deposit: ComboboxOption | null, amount: number | null, allocations: Record<string, number | null>, fee = '') =>
  JSON.stringify([fee, header, customer?.value, deposit?.value, amount, Object.entries(allocations).filter(([, value]) => value).sort()])

/**
 * The payment form page: new (`payment` undefined; `invoice` prefills its customer and allocates its balance;
 * `contact` just the customer) or edit. The amount follows the allocations until it is typed; what is not allocated
 * stays as credit the customer still has. Editing can move money between invoices (the payment's own allocations
 * count as available).
 */
export function PaymentForm({ payment, invoice, contact, prefill = {} }: { payment?: Payment; invoice?: Invoice; contact?: Contact; prefill?: FormPrefill }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { decimals, format } = useMoney()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const bankFee = useBankFee(payment, accounts)
  const deposits = accounts.filter((account) => account.active && account.children === 0 && (account.type === 'cash' || account.type === 'bank'))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const defaultDeposit = deposits.find((account) => account.id === prefill.accountId) ?? deposits.find((account) => account.type === 'cash') ?? deposits[0]

  const startCustomer: ComboboxOption | null = payment ? { value: String(payment.contact_id), label: payment.contact_name }
    : invoice ? { value: String(invoice.contact_id), label: invoice.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startDeposit: ComboboxOption | null = payment ? (() => { const [code = '', ...name] = payment.deposit_account_name.split(' '); return { value: String(payment.deposit_account_id), label: name.join(' '), hint: code } })()
    : defaultDeposit ? accountOption(defaultDeposit) : null
  const startAllocations: Record<string, number | null> = payment ? Object.fromEntries(payment.allocations.map((a) => [keyOf(a.invoice_id), a.amount]))
    : invoice && invoice.status !== 'draft' && invoice.balance > 0 ? { [keyOf(invoice.id)]: invoice.balance } : {}
  const initialHeader: Header = { number: payment?.number ?? '', date: payment?.date ?? prefill.date ?? books?.today ?? '', reference: payment?.reference ?? '', notes: payment?.notes ?? '' }

  const [header, setHeader] = useState<Header>(initialHeader)
  const [customer, setCustomer] = useState<ComboboxOption | null>(startCustomer)
  const [deposit, setDeposit] = useState<ComboboxOption | null>(startDeposit)
  const [amount, setAmount] = useState<number | null>(payment?.amount ?? prefill.amount ?? null)
  const [amountTouched, setAmountTouched] = useState(!!payment || prefill.amount !== undefined)
  const [allocations, setAllocations] = useState<Record<string, number | null>>(startAllocations)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startCustomer, startDeposit, payment?.amount ?? prefill.amount ?? null, startAllocations, bankFee.key))
  const [errors, setErrors] = useState<Errors>({})
  const [rowError, setRowError] = useState<{ key: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState<string | null>(null)
  const pending = useRef<((option: ComboboxOption | null) => void) | null>(null)

  const open = useQuery<OpenItems>({ queryKey: [`/api/payments/open?contact=${customer?.value}&payment=${payment?.id ?? 0}`], enabled: !!customer })
  const items = open.data
  const allocatedTotal = Object.values(allocations).reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const total = amountTouched ? (amount ?? 0) : allocatedTotal
  const credit = total - allocatedTotal
  const dirty = snapshot(header, customer, deposit, amountTouched ? amount : null, allocations, bankFee.key) !== saved
  const fail = (field: keyof Errors, message: string) => setErrors({ [field]: message })

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function setAllocation(key: string, value: number | null) {
    setAllocations((current) => ({ ...current, [key]: value }))
    setRowError(null); setErrors((current) => ({ ...current, allocations: undefined, amount: undefined }))
  }

  function allocateAutomatically() {
    if (!items) return
    let left = total
    const next: Record<string, number | null> = {}
    const targets = [...(items.opening.available > 0 ? [{ key: OPENING, available: items.opening.available }] : []), ...items.invoices.map((item) => ({ key: keyOf(item.id), available: item.available }))]
    for (const target of targets) {
      const part = Math.min(left, target.available)
      if (part > 0) { next[target.key] = part; left -= part }
    }
    setAllocations(next); setRowError(null)
  }

  function chooseCustomer(option: ComboboxOption | null) {
    setCustomer(option)
    setAllocations({}); setRowError(null)
    setErrors((current) => ({ ...current, contactId: undefined }))
  }

  const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const searchDeposits = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return deposits.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).map(accountOption)
  }

  async function save(after: 'view' | 'new', leave: (go: () => void) => void) {
    if (!customer) return fail('contactId', 'Pilih pelanggan.')
    if (!deposit) return fail('depositAccountId', 'Pilih rekening penerima.')
    if (total < 1) return fail('amount', 'Isi jumlah pembayaran, atau alokasikan ke faktur.')
    if (allocatedTotal > total) return fail('amount', 'Alokasi melebihi jumlah pembayaran.')
    if (bankFee.amount > 0 && bankFee.amount >= total) return fail('fee', 'Biaya bank harus lebih kecil dari jumlah pembayaran.')
    if (bankFee.amount > 0 && !bankFee.account) return fail('feeAccountId', 'Pilih akun biaya bank.')
    const chosen = Object.entries(allocations).filter(([, value]) => value && value > 0)
    const input: PaymentInput = {
      ...header, contactId: Number(customer.value), depositAccountId: Number(deposit.value), amount: total, ...bankFee.input, ...(payment ? { version: payment.version } : {}),
      allocations: chosen.map(([key, value]) => ({ invoiceId: key === OPENING ? null : Number(key.slice(4)), amount: value! })),
    }
    setBusy(true); setErrors({}); setRowError(null)
    try {
      const { payment: result } = payment
        ? await request<{ payment: Payment }>(`/api/payments/${payment.id}`, 'PUT', input)
        : await request<{ payment: Payment }>('/api/payments', 'POST', input)
      toast.success(`${result.number} disimpan.${result.unapplied > 0 ? ` Kredit tersisa ${format(result.unapplied)}.` : ''}`)
      await queryClient.invalidateQueries({ queryKey: ['/api/payments/open'] })
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '' }
        setHeader(fresh); setCustomer(null); setAmount(null); setAmountTouched(false); setAllocations({})
        bankFee.reset()
        setSaved(snapshot(fresh, null, deposit, null, {}))
        leave(() => navigate('/app/payments/new', { replace: true }))
      } else leave(() => navigate(prefill.returnTo ? returnWithSource(prefill.returnTo, 'payment_received', result.id) : `/app/payments?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan pembayaran.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const row = field && /^allocations\.(\d+)/.exec(field)
      if (row) {
        const key = chosen[Number(row[1])]?.[0]
        if (key) setRowError({ key, message })
        setErrors({ allocations: message })
      } else if (field && ['number', 'date', 'reference', 'notes', 'contactId', 'depositAccountId', 'amount', 'fee', 'feeAccountId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, ...(prefill.returnTo ? [] : [{ id: 'save-new', label: 'Simpan & buat baru' }])]
  const rows = items ? [
    ...(items.opening.available > 0 || items.opening.allocated > 0 ? [{ key: OPENING, label: 'Saldo awal', sub: 'Piutang sebelum pembukuan dimulai', due: null as string | null, total: items.opening.available, available: items.opening.available }] : []),
    ...items.invoices.map((item) => ({ key: keyOf(item.id), label: item.number, sub: formatDate(item.date), due: item.due_date, total: item.total, available: item.available })),
  ] : []

  return <>
    <FormPage title={payment ? `Ubah ${payment.number}` : 'Pembayaran diterima baru'}
      description="Uang yang diterima dari pelanggan. Alokasikan ke faktur yang dibayar; sisanya tersimpan sebagai kredit pelanggan."
      back={{ to: '/app/payments', label: 'Pembayaran diterima' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(prefill.returnTo ?? (payment ? `/app/payments?view=${payment.id}` : '/app/payments'))}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="payment-customer" label="Pelanggan" error={errors.contactId}>
            <Combobox id="payment-customer" value={customer} onChange={chooseCustomer} search={searchCustomers} placeholder="Pilih pelanggan" invalid={!!errors.contactId}
              createLabel="Buat pelanggan" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pending.current = resolve; setCreating(text) })} />
          </Field>
        </div>
        <Field id="payment-date" label="Tanggal" error={errors.date}>
          <Input id="payment-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="payment-number" label="Nomor" error={errors.number} hint={payment ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="payment-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="payment-deposit" label="Diterima di" error={errors.depositAccountId} hint="Akun kas atau bank tempat uang masuk.">
            <Combobox id="payment-deposit" value={deposit} onChange={(option) => { setDeposit(option); setErrors((current) => ({ ...current, depositAccountId: undefined })) }} search={searchDeposits} placeholder="Pilih akun kas atau bank" invalid={!!errors.depositAccountId} />
          </Field>
        </div>
        <Field id="payment-amount" label="Jumlah diterima" error={errors.amount} hint={amountTouched ? undefined : 'Mengikuti alokasi di bawah, atau ketik jumlahnya.'}>
          <NumberInput id="payment-amount" value={total > 0 || amountTouched ? total : null} decimals={decimals} min={0} aria-invalid={!!errors.amount}
            onChange={(value) => { setAmount(value); setAmountTouched(value !== null); setErrors((current) => ({ ...current, amount: undefined })) }} />
        </Field>
        <Field id="payment-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="payment-reference" value={header.reference} maxLength={100} placeholder="No. transfer, cek" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <BankFeeFields state={bankFee} side="in" total={total} decimals={decimals} format={format} errors={errors}
          onEdit={() => setErrors((current) => ({ ...current, fee: undefined, feeAccountId: undefined }))} />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Dibayarkan untuk</h2>
          {rows.length > 0 && amountTouched && <Button type="button" size="sm" variant="outline" onClick={allocateAutomatically}><Wand2 />Alokasikan otomatis</Button>}
        </div>
        {!customer ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pilih pelanggan untuk melihat faktur yang belum lunas.</p>
          : open.isPending ? <Skeleton className="h-32 w-full" />
          : open.error ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{open.error.message}</AlertDescription></Alert>
          : rows.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pelanggan ini tidak punya faktur yang belum lunas. Pembayaran akan tersimpan sebagai kredit.</p>
          : <div className="rounded-lg border">
            <Table>
              <TableHeader><TableRow>
                <TableHead className="w-14 sm:w-16">Lunas</TableHead><TableHead>Faktur</TableHead>
                <TableHead className="hidden sm:table-cell">Jatuh tempo</TableHead><TableHead className="hidden text-right md:table-cell">Total</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Sisa</TableHead><TableHead className="w-32 text-right sm:w-44">Dibayar</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const value = allocations[row.key] ?? null
                  return <TableRow key={row.key} className={cn(rowError?.key === row.key && 'bg-destructive/5')}>
                    <TableCell><Checkbox aria-label={`Lunasi ${row.label}`} checked={value === row.available && row.available > 0}
                      onCheckedChange={(checked) => setAllocation(row.key, checked ? row.available : null)} /></TableCell>
                    <TableCell className="whitespace-normal"><span className="font-medium">{row.label}</span><p className="text-xs text-muted-foreground">{row.sub}</p><p className="text-xs tabular-nums text-muted-foreground sm:hidden">Sisa {format(row.available)}</p></TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">{row.due ? formatDate(row.due) : '—'}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{row.due ? format(row.total) : '—'}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{format(row.available)}</TableCell>
                    <TableCell>
                      <NumberInput value={value} decimals={decimals} min={0} max={row.available} aria-label={`Dibayar untuk ${row.label}`} aria-invalid={rowError?.key === row.key}
                        onChange={(next) => setAllocation(row.key, next)} />
                    </TableCell>
                  </TableRow>
                })}
              </TableBody>
              <TableFooter><TableRow>
                <TableCell colSpan={2} className="sm:hidden">Dialokasikan</TableCell>
                <TableCell colSpan={4} className="hidden sm:table-cell md:hidden">Dialokasikan</TableCell>
                <TableCell colSpan={5} className="hidden md:table-cell">Dialokasikan</TableCell>
                <TableCell className="text-right tabular-nums">{format(allocatedTotal)}</TableCell>
              </TableRow></TableFooter>
            </Table>
          </div>}
        {errors.allocations && <p className="text-sm text-destructive">{errors.allocations}</p>}
        {items && items.credit > 0 && <p className="text-xs text-muted-foreground">Pelanggan ini masih punya kredit {format(items.credit)} dari pembayaran lain. Ubah pembayaran itu untuk menerapkannya ke faktur.</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Field id="payment-notes" label="Catatan (opsional)" error={errors.notes}>
          <Textarea id="payment-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
        </Field>
        <div className="space-y-2 rounded-lg border p-4 text-sm">
          <Row label="Jumlah diterima" value={format(total)} />
          <Row label="Dialokasikan ke faktur" value={format(allocatedTotal)} />
          <div className={cn('border-t pt-2', credit < 0 && 'text-destructive')}>
            <Row label={credit < 0 ? 'Alokasi melebihi jumlah' : 'Kredit pelanggan (belum dialokasikan)'} value={format(Math.abs(credit))} strong />
          </div>
        </div>
      </div>
    </FormPage>
    <QuickContactSheet kind="customer" open={creating !== null} initialName={creating ?? ''}
      onCreated={(created) => { pending.current?.({ value: String(created.id), label: created.display_name }); pending.current = null }}
      onClose={() => { pending.current?.(null); pending.current = null; setCreating(null) }} />
  </>
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex items-center justify-between gap-4', strong && 'font-semibold')}>
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span><span className="tabular-nums">{value}</span>
  </div>
}
