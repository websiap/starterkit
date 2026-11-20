/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { accountType } from '@/features/ledger/account-types'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ContactHit } from '@/features/contacts/contract'
import { KIND_LABELS, isIncoming, type BankTransaction, type TransactionKind } from '../contract'

/** What each kind calls its two accounts, and the counter account the template suggests (by code). */
const WORDS: Record<TransactionKind, { account: string; counter: string; counterHint: string; contact: string; suggested?: string }> = {
  money_in: { account: 'Diterima di', counter: 'Sumber pemasukan', counterHint: 'Akun pendapatan atau lainnya. Uang dari pelanggan dicatat lewat Pembayaran diterima.', contact: 'Diterima dari (opsional)' },
  money_out: { account: 'Dibayar dari', counter: 'Untuk', counterHint: 'Akun beban atau lainnya. Pembayaran tagihan pemasok dicatat lewat Pembayaran tagihan.', contact: 'Dibayarkan kepada (opsional)' },
  transfer: { account: 'Dari akun', counter: 'Ke akun', counterHint: 'Akun kas atau bank tujuan.', contact: '' },
  owner_contribution: { account: 'Diterima di', counter: 'Akun modal', counterHint: 'Akun ekuitas, biasanya Modal Pemilik.', contact: 'Disetor oleh (opsional)', suggested: '3-10000' },
  owner_drawing: { account: 'Dibayar dari', counter: 'Akun prive', counterHint: 'Akun ekuitas, biasanya Prive.', contact: 'Diambil oleh (opsional)', suggested: '3-10100' },
}

const CASH_OR_BANK = new Set(['cash', 'bank'])
const NOT_A_COUNTER = new Set(['accounts-receivable', 'accounts-payable', 'cash', 'bank', 'inventory'])
const byCode = (a: Account, b: Account) => a.code.localeCompare(b.code, undefined, { numeric: true })
const optionOf = (id: number, name: string): ComboboxOption => { const [code = '', ...rest] = name.split(' '); return { value: String(id), label: rest.join(' '), hint: code } }

type Fields = { date: string; account: ComboboxOption | null; counter: ComboboxOption | null; contact: ComboboxOption | null; amount: number | null; memo: string; reference: string; number: string }

/**
 * The form of one cash or bank transaction, as a sheet: new (`transaction` undefined, `kind` chosen by the caller;
 * `accountId` preselects the cash or bank account) or edit. After saving, `onSaved` (which must close the sheet) is
 * called when given, else `onClose`.
 */
export function TransactionSheet({ kind, transaction, accountId, open, onClose, onSaved }: {
  kind: TransactionKind
  transaction?: BankTransaction
  accountId?: number
  open: boolean
  onClose: () => void
  onSaved?: (transaction: BankTransaction) => void
}) {
  const { decimals, format } = useMoney()
  const { data: books } = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'], enabled: open }).data?.items ?? []
  const postable = accounts.filter((account) => account.active && account.children === 0).sort(byCode)
  const cashOrBank = postable.filter((account) => CASH_OR_BANK.has(account.type))
  const counters = kind === 'transfer' ? cashOrBank
    : kind === 'owner_contribution' || kind === 'owner_drawing' ? postable.filter((account) => accountType(account.type)?.root === 'equity')
    : postable.filter((account) => !NOT_A_COUNTER.has(account.type))
  const words = WORDS[kind]

  const blank = (): Fields => {
    if (transaction) return {
      date: transaction.date, account: optionOf(transaction.account_id, transaction.account_name), counter: optionOf(transaction.counter_account_id, transaction.counter_account_name),
      contact: transaction.contact_id ? { value: String(transaction.contact_id), label: transaction.contact_name ?? '' } : null,
      amount: transaction.amount, memo: transaction.memo, reference: transaction.reference, number: transaction.number,
    }
    const own = cashOrBank.find((account) => account.id === accountId) ?? cashOrBank.find((account) => account.type === 'cash') ?? cashOrBank[0]
    const suggested = words.suggested ? counters.find((account) => account.code === words.suggested) : undefined
    return { date: books?.today ?? '', account: own ? accountOption(own) : null, counter: suggested ? accountOption(suggested) : null, contact: null, amount: null, memo: '', reference: '', number: '' }
  }
  const [fields, setFields] = useState<Fields>(blank)
  const [start, setStart] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const loaded = accounts.length > 0
  useEffect(() => {
    if (!open || !loaded) return
    const next = blank()
    setFields(next); setStart(JSON.stringify(next)); setError(null)
  }, [open, loaded, transaction?.id, transaction?.version, kind, accountId])

  const set = (patch: Partial<Fields>) => setFields((current) => ({ ...current, ...patch }))
  const pick = (list: Account[]) => async (q: string) => list.filter((account) => !q.trim() || `${account.code} ${account.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60).map(accountOption)
  const searchContacts = async (q: string): Promise<ComboboxOption[]> =>
    q.trim() ? (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description })) : []

  async function save() {
    setBusy(true); setError(null)
    try {
      const body = {
        kind, number: fields.number, date: fields.date, accountId: Number(fields.account?.value ?? 0), counterAccountId: Number(fields.counter?.value ?? 0),
        contactId: kind === 'transfer' || !fields.contact ? null : Number(fields.contact.value), amount: fields.amount ?? 0, memo: fields.memo, reference: fields.reference,
        ...(transaction ? { version: transaction.version } : {}),
      }
      const { transaction: saved } = transaction
        ? await request<{ transaction: BankTransaction }>(`/api/bank-transactions/${transaction.id}`, 'PUT', body)
        : await request<{ transaction: BankTransaction }>('/api/bank-transactions', 'POST', body)
      toast.success(transaction ? `${saved.number} disimpan.` : `${KIND_LABELS[kind]} ${format(saved.amount)} dicatat (${saved.number}).`)
      // One of the two, not both: each may change the URL, and two changes in a row would overwrite each other.
      if (onSaved) onSaved(saved)
      else onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal menyimpan transaksi.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  const known = ['date', 'accountId', 'counterAccountId', 'contactId', 'amount', 'memo', 'reference', 'number']
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={JSON.stringify(fields) !== start} busy={busy} onSubmit={() => void save()}
    title={transaction ? `Ubah ${transaction.number}` : KIND_LABELS[kind]}
    description={kind === 'transfer' ? 'Memindahkan uang antar akun kas atau bank milik usaha.' : isIncoming(kind) ? 'Uang masuk ke kas atau bank.' : 'Uang keluar dari kas atau bank.'}>
    {error && !known.includes(error.field ?? '') && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="bank-date" label="Tanggal" error={on('date')}>
      <Input id="bank-date" type="date" value={fields.date} aria-invalid={!!on('date')} onChange={(event) => set({ date: event.target.value })} />
    </Field>
    <Field id="bank-account" label={words.account} error={on('accountId')}>
      <Combobox id="bank-account" value={fields.account} onChange={(account) => set({ account })} placeholder="Pilih akun kas atau bank" invalid={!!on('accountId')} search={pick(cashOrBank)} />
    </Field>
    <Field id="bank-counter" label={words.counter} error={on('counterAccountId')} hint={words.counterHint}>
      <Combobox id="bank-counter" value={fields.counter} onChange={(counter) => set({ counter })} placeholder="Pilih akun" invalid={!!on('counterAccountId')}
        search={pick(kind === 'transfer' ? cashOrBank.filter((account) => String(account.id) !== fields.account?.value) : counters)} />
    </Field>
    <Field id="bank-amount" label="Jumlah" error={on('amount')}>
      <NumberInput id="bank-amount" value={fields.amount} decimals={decimals} min={1} aria-invalid={!!on('amount')} onChange={(amount) => set({ amount })} />
    </Field>
    {kind !== 'transfer' && <Field id="bank-contact" label={words.contact} error={on('contactId')}>
      <Combobox id="bank-contact" value={fields.contact} onChange={(contact) => set({ contact })} clearable placeholder="Cari pelanggan atau pemasok" invalid={!!on('contactId')} search={searchContacts} />
    </Field>}
    <Field id="bank-memo" label="Keterangan" error={on('memo')}>
      <Textarea id="bank-memo" value={fields.memo} maxLength={500} rows={2} placeholder={kind === 'transfer' ? 'Isi kas kecil' : isIncoming(kind) ? 'Bunga bank bulan ini' : 'Beli alat tulis'} onChange={(event) => set({ memo: event.target.value })} />
    </Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="bank-reference" label="Referensi (opsional)" error={on('reference')}>
        <Input id="bank-reference" value={fields.reference} maxLength={100} placeholder="No. bukti atau transfer" onChange={(event) => set({ reference: event.target.value })} />
      </Field>
      <Field id="bank-number" label="Nomor" error={on('number')} hint={transaction ? undefined : 'Kosongkan untuk nomor otomatis.'}>
        <Input id="bank-number" value={fields.number} maxLength={30} placeholder="Otomatis" onChange={(event) => set({ number: event.target.value })} />
      </Field>
    </div>
  </FormSheet>
}
