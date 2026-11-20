/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ContactHit } from '@/features/contacts/contract'
import type { StatementLineRow } from '../contract'

// Receivables and payables go through payments; money between cash and bank accounts is a transfer.
const NOT_A_COUNTER = new Set(['accounts-receivable', 'accounts-payable', 'cash', 'bank', 'inventory'])

/** "Kategorikan": one or more new statement lines become money-in and money-out transactions to one account. */
export function CategorizeSheet({ lines, open, onClose, onDone }: { lines: StatementLineRow[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const { format } = useMoney()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'], enabled: open }).data?.items ?? []
  const counters = accounts.filter((account) => account.active && account.children === 0 && !NOT_A_COUNTER.has(account.type))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const [counter, setCounter] = useState<ComboboxOption | null>(null)
  const [contact, setContact] = useState<ComboboxOption | null>(null)
  const [memo, setMemo] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setCounter(null); setContact(null); setMemo(''); setError(null) } }, [open])

  const incoming = lines.filter((line) => line.amount > 0).reduce((sum, line) => sum + line.amount, 0)
  const outgoing = lines.filter((line) => line.amount < 0).reduce((sum, line) => sum - line.amount, 0)
  const one = lines.length === 1 ? lines[0]! : null

  async function save() {
    if (!counter) return setError({ field: 'counterAccountId', message: 'Pilih akun.' })
    setBusy(true); setError(null)
    try {
      const { categorized } = await request<{ categorized: number }>('/api/bank-statements/categorize', 'POST', {
        lineIds: lines.map((line) => line.id), counterAccountId: Number(counter.value), contactId: contact ? Number(contact.value) : null, memo,
      })
      toast.success(`${categorized} baris dikategorikan ke ${counter.label}.`)
      onDone()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal mengategorikan.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={counter !== null || memo !== ''} busy={busy} onSubmit={() => void save()} submitLabel="Kategorikan"
    title={one ? 'Kategorikan mutasi' : `Kategorikan ${lines.length} baris`}
    description={one ? `${formatDate(one.date)} · ${one.description}` : 'Setiap baris menjadi transaksi uang masuk atau uang keluar ke akun yang sama.'}>
    {error && !['counterAccountId', 'contactId', 'memo'].includes(error.field ?? '') && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <div className="rounded-lg border p-3 text-sm">
      {incoming > 0 && <p className="flex justify-between gap-4"><span className="text-muted-foreground">Uang masuk</span><span className="tabular-nums">+{format(incoming)}</span></p>}
      {outgoing > 0 && <p className="flex justify-between gap-4"><span className="text-muted-foreground">Uang keluar</span><span className="tabular-nums">−{format(outgoing)}</span></p>}
    </div>
    <Field id="categorize-account" label="Akun" error={on('counterAccountId')} hint="Akun pendapatan, beban, atau lainnya. Uang dari pelanggan atau ke pemasok dicatat lewat pembayaran.">
      <Combobox id="categorize-account" value={counter} onChange={setCounter} placeholder="Pilih akun" invalid={!!on('counterAccountId')}
        search={async (q) => counters.filter((account) => !q.trim() || `${account.code} ${account.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60).map(accountOption)} />
    </Field>
    <Field id="categorize-contact" label="Kontak (opsional)" error={on('contactId')}>
      <Combobox id="categorize-contact" value={contact} onChange={setContact} clearable placeholder="Cari pelanggan atau pemasok" invalid={!!on('contactId')}
        search={async (q) => q.trim() ? (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description })) : []} />
    </Field>
    <Field id="categorize-memo" label="Keterangan (opsional)" error={on('memo')} hint="Kosongkan untuk memakai keterangan dari mutasi.">
      <Textarea id="categorize-memo" value={memo} maxLength={500} rows={2} onChange={(event) => setMemo(event.target.value)} />
    </Field>
  </FormSheet>
}
