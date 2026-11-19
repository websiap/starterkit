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
import type { Bill, OpenBills, PaymentMade } from '../contract'
import type { PaymentMadeInput } from '../contract'

type Header = { number: string; date: string; reference: string; notes: string }
type Errors = Partial<Record<keyof Header | 'contactId' | 'paymentAccountId' | 'amount' | 'fee' | 'feeAccountId' | 'allocations' | 'form', string>>
/** Allocation keys: `opening` or `inv:<id>`. */
const OPENING = 'opening'
const keyOf = (billId: number | null) => (billId === null ? OPENING : `inv:${billId}`)

const snapshot = (header: Header, vendor: ComboboxOption | null, paidFrom: ComboboxOption | null, amount: number | null, allocations: Record<string, number | null>, fee = '') =>
  JSON.stringify([fee, header, vendor?.value, paidFrom?.value, amount, Object.entries(allocations).filter(([, value]) => value).sort()])

/**
 * The payment form page: new (`payment` undefined; `bill` prefills its vendor and allocates its balance;
 * `contact` just the vendor) or edit. The amount follows the allocations until it is typed; what is not allocated
 * stays as credit the vendor still has. Editing can move money between bills (the payment's own allocations
 * count as available).
 */
export function PaymentMadeForm({ payment, bill, contact, prefill = {} }: { payment?: PaymentMade; bill?: Bill; contact?: Contact; prefill?: FormPrefill }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: books } = useBooksState()
  const { decimals, format } = useMoney()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const bankFee = useBankFee(payment, accounts)
  const cashAccounts = accounts.filter((account) => account.active && account.children === 0 && (account.type === 'cash' || account.type === 'bank'))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const defaultPaidFrom = cashAccounts.find((account) => account.id === prefill.accountId) ?? cashAccounts.find((account) => account.type === 'cash') ?? cashAccounts[0]

  const startVendor: ComboboxOption | null = payment ? { value: String(payment.contact_id), label: payment.contact_name }
    : bill ? { value: String(bill.contact_id), label: bill.contact_name } : contact ? { value: String(contact.id), label: contact.display_name } : null
  const startPaidFrom: ComboboxOption | null = payment ? (() => { const [code = '', ...name] = payment.payment_account_name.split(' '); return { value: String(payment.payment_account_id), label: name.join(' '), hint: code } })()
    : defaultPaidFrom ? accountOption(defaultPaidFrom) : null
  const startAllocations: Record<string, number | null> = payment ? Object.fromEntries(payment.allocations.map((a) => [keyOf(a.bill_id), a.amount]))
    : bill && bill.status !== 'draft' && bill.balance > 0 ? { [keyOf(bill.id)]: bill.balance } : {}
  const initialHeader: Header = { number: payment?.number ?? '', date: payment?.date ?? prefill.date ?? books?.today ?? '', reference: payment?.reference ?? '', notes: payment?.notes ?? '' }

  const [header, setHeader] = useState<Header>(initialHeader)
  const [vendor, setVendor] = useState<ComboboxOption | null>(startVendor)
  const [paidFrom, setPaidFrom] = useState<ComboboxOption | null>(startPaidFrom)
  const [amount, setAmount] = useState<number | null>(payment?.amount ?? prefill.amount ?? null)
  const [amountTouched, setAmountTouched] = useState(!!payment || prefill.amount !== undefined)
  const [allocations, setAllocations] = useState<Record<string, number | null>>(startAllocations)
  const [saved, setSaved] = useState(() => snapshot(initialHeader, startVendor, startPaidFrom, payment?.amount ?? prefill.amount ?? null, startAllocations, bankFee.key))
  const [errors, setErrors] = useState<Errors>({})
  const [rowError, setRowError] = useState<{ key: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState<string | null>(null)
  const pending = useRef<((option: ComboboxOption | null) => void) | null>(null)

  const open = useQuery<OpenBills>({ queryKey: [`/api/payments-made/open?contact=${vendor?.value}&payment=${payment?.id ?? 0}`], enabled: !!vendor })
  const items = open.data
  const allocatedTotal = Object.values(allocations).reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const total = amountTouched ? (amount ?? 0) : allocatedTotal
  const credit = total - allocatedTotal
  const dirty = snapshot(header, vendor, paidFrom, amountTouched ? amount : null, allocations, bankFee.key) !== saved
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
    const targets = [...(items.opening.available > 0 ? [{ key: OPENING, available: items.opening.available }] : []), ...items.bills.map((item) => ({ key: keyOf(item.id), available: item.available }))]
    for (const target of targets) {
      const part = Math.min(left, target.available)
      if (part > 0) { next[target.key] = part; left -= part }
    }
    setAllocations(next); setRowError(null)
  }

  function chooseVendor(option: ComboboxOption | null) {
    setVendor(option)
    setAllocations({}); setRowError(null)
    setErrors((current) => ({ ...current, contactId: undefined }))
  }

  const searchVendors = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'vendor' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const searchCashAccounts = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return cashAccounts.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).map(accountOption)
  }

  async function save(after: 'view' | 'new', leave: (go: () => void) => void) {
    if (!vendor) return fail('contactId', 'Pilih pemasok.')
    if (!paidFrom) return fail('paymentAccountId', 'Pilih rekening penerima.')
    if (total < 1) return fail('amount', 'Isi jumlah pembayaran, atau alokasikan ke tagihan.')
    if (allocatedTotal > total) return fail('amount', 'Alokasi melebihi jumlah pembayaran.')
    if (bankFee.amount > 0 && bankFee.amount >= total) return fail('fee', 'Biaya bank harus lebih kecil dari jumlah pembayaran.')
    if (bankFee.amount > 0 && !bankFee.account) return fail('feeAccountId', 'Pilih akun biaya bank.')
    const chosen = Object.entries(allocations).filter(([, value]) => value && value > 0)
    const input: PaymentMadeInput = {
      ...header, contactId: Number(vendor.value), paymentAccountId: Number(paidFrom.value), amount: total, ...bankFee.input, ...(payment ? { version: payment.version } : {}),
      allocations: chosen.map(([key, value]) => ({ billId: key === OPENING ? null : Number(key.slice(4)), amount: value! })),
    }
    setBusy(true); setErrors({}); setRowError(null)
    try {
      const { payment: result } = payment
        ? await request<{ payment: PaymentMade }>(`/api/payments-made/${payment.id}`, 'PUT', input)
        : await request<{ payment: PaymentMade }>('/api/payments-made', 'POST', input)
      toast.success(`${result.number} disimpan.${result.unapplied > 0 ? ` Kredit tersisa ${format(result.unapplied)}.` : ''}`)
      await queryClient.invalidateQueries({ queryKey: ['/api/payments-made/open'] })
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', notes: '' }
        setHeader(fresh); setVendor(null); setAmount(null); setAmountTouched(false); setAllocations({})
        bankFee.reset()
        setSaved(snapshot(fresh, null, paidFrom, null, {}))
        leave(() => navigate('/app/payments-made/new', { replace: true }))
      } else leave(() => navigate(prefill.returnTo ? returnWithSource(prefill.returnTo, 'payment_made', result.id) : `/app/payments-made?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan pembayaran.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const row = field && /^allocations\.(\d+)/.exec(field)
      if (row) {
        const key = chosen[Number(row[1])]?.[0]
        if (key) setRowError({ key, message })
        setErrors({ allocations: message })
      } else if (field && ['number', 'date', 'reference', 'notes', 'contactId', 'paymentAccountId', 'amount', 'fee', 'feeAccountId'].includes(field)) setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const actions: FormAction[] = [{ id: 'save', label: 'Simpan', primary: true }, ...(prefill.returnTo ? [] : [{ id: 'save-new', label: 'Simpan & buat baru' }])]
  const rows = items ? [
    ...(items.opening.available > 0 || items.opening.allocated > 0 ? [{ key: OPENING, label: 'Saldo awal', sub: 'Utang sebelum pembukuan dimulai', due: null as string | null, total: items.opening.available, available: items.opening.available }] : []),
    ...items.bills.map((item) => ({ key: keyOf(item.id), label: item.number, sub: formatDate(item.date), due: item.due_date, total: item.total, available: item.available })),
  ] : []

  return <>
    <FormPage title={payment ? `Ubah ${payment.number}` : 'Pembayaran tagihan baru'}
      description="Uang yang dibayarkan kepada pemasok. Alokasikan ke tagihan yang dibayar; sisanya tersimpan sebagai kredit kita di pemasok."
      back={{ to: '/app/payments-made', label: 'Pembayaran tagihan' }} dirty={dirty} busy={busy} actions={actions}
      onCancel={() => navigate(prefill.returnTo ?? (payment ? `/app/payments-made?view=${payment.id}` : '/app/payments-made'))}
      onAction={(id, leave) => void save(id === 'save-new' ? 'new' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Field id="payment-vendor" label="Pemasok" error={errors.contactId}>
            <Combobox id="payment-vendor" value={vendor} onChange={chooseVendor} search={searchVendors} placeholder="Pilih pemasok" invalid={!!errors.contactId}
              createLabel="Buat pemasok" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pending.current = resolve; setCreating(text) })} />
          </Field>
        </div>
        <Field id="payment-date" label="Tanggal" error={errors.date}>
          <Input id="payment-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="payment-number" label="Nomor" error={errors.number} hint={payment ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="payment-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="payment-paidFrom" label="Dibayar dari" error={errors.paymentAccountId} hint="Akun kas atau bank tempat uang keluar.">
            <Combobox id="payment-paidFrom" value={paidFrom} onChange={(option) => { setPaidFrom(option); setErrors((current) => ({ ...current, paymentAccountId: undefined })) }} search={searchCashAccounts} placeholder="Pilih akun kas atau bank" invalid={!!errors.paymentAccountId} />
          </Field>
        </div>
        <Field id="payment-amount" label="Jumlah dibayar" error={errors.amount} hint={amountTouched ? undefined : 'Mengikuti alokasi di bawah, atau ketik jumlahnya.'}>
          <NumberInput id="payment-amount" value={total > 0 || amountTouched ? total : null} decimals={decimals} min={0} aria-invalid={!!errors.amount}
            onChange={(value) => { setAmount(value); setAmountTouched(value !== null); setErrors((current) => ({ ...current, amount: undefined })) }} />
        </Field>
        <Field id="payment-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="payment-reference" value={header.reference} maxLength={100} placeholder="No. transfer, cek" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
        <BankFeeFields state={bankFee} side="out" total={total} decimals={decimals} format={format} errors={errors}
          onEdit={() => setErrors((current) => ({ ...current, fee: undefined, feeAccountId: undefined }))} />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Dibayarkan untuk</h2>
          {rows.length > 0 && amountTouched && <Button type="button" size="sm" variant="outline" onClick={allocateAutomatically}><Wand2 />Alokasikan otomatis</Button>}
        </div>
        {!vendor ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pilih pemasok untuk melihat tagihan yang belum lunas.</p>
          : open.isPending ? <Skeleton className="h-32 w-full" />
          : open.error ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{open.error.message}</AlertDescription></Alert>
          : rows.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pemasok ini tidak punya tagihan yang belum lunas. Pembayaran akan tersimpan sebagai kredit.</p>
          : <div className="rounded-lg border">
            <Table>
              <TableHeader><TableRow>
                <TableHead className="w-14 sm:w-16">Lunas</TableHead><TableHead>Tagihan</TableHead>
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
        {items && items.credit > 0 && <p className="text-xs text-muted-foreground">Pemasok ini masih punya kredit {format(items.credit)} dari pembayaran lain. Ubah pembayaran itu untuk menerapkannya ke tagihan.</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Field id="payment-notes" label="Catatan (opsional)" error={errors.notes}>
          <Textarea id="payment-notes" rows={3} maxLength={1000} value={header.notes} onChange={(event) => edit({ notes: event.target.value })} />
        </Field>
        <div className="space-y-2 rounded-lg border p-4 text-sm">
          <Row label="Jumlah dibayar" value={format(total)} />
          <Row label="Dialokasikan ke tagihan" value={format(allocatedTotal)} />
          <div className={cn('border-t pt-2', credit < 0 && 'text-destructive')}>
            <Row label={credit < 0 ? 'Alokasi melebihi jumlah' : 'Kredit pemasok (belum dialokasikan)'} value={format(Math.abs(credit))} strong />
          </div>
        </div>
      </div>
    </FormPage>
    <QuickContactSheet kind="vendor" open={creating !== null} initialName={creating ?? ''}
      onCreated={(created) => { pending.current?.({ value: String(created.id), label: created.display_name }); pending.current = null }}
      onClose={() => { pending.current?.(null); pending.current = null; setCreating(null) }} />
  </>
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex items-center justify-between gap-4', strong && 'font-semibold')}>
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span><span className="tabular-nums">{value}</span>
  </div>
}
