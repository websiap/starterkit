/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { VendorCredit, CreditOpenBills } from '../contract'

const OPENING = 'opening'
const keyOf = (billId: number | null) => (billId === null ? OPENING : `inv:${billId}`)

/** "Terapkan ke tagihan": sets how a credit note is applied to the vendor's open bills and opening balance. */
export function ApplyCreditSheet({ note, open, onClose }: { note: VendorCredit; open: boolean; onClose: () => void }) {
  const { decimals, format } = useMoney()
  const queryClient = useQueryClient()
  const items = useQuery<CreditOpenBills>({ queryKey: [`/api/vendor-credits/${note.id}/open`], enabled: open })
  const start = Object.fromEntries(note.allocations.map((a) => [keyOf(a.bill_id), a.amount])) as Record<string, number | null>
  const [allocations, setAllocations] = useState<Record<string, number | null>>(start)
  const [error, setError] = useState<{ key?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setAllocations(start); setError(null) } }, [open, note.version])

  const total = Object.values(allocations).reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const data = items.data
  const limit = data?.limit ?? note.total - note.refunded_total
  const dirty = JSON.stringify(Object.entries(allocations).filter(([, v]) => v).sort()) !== JSON.stringify(Object.entries(start).filter(([, v]) => v).sort())
  const rows = data ? [
    ...(data.opening.available > 0 || data.opening.allocated > 0 ? [{ key: OPENING, label: 'Saldo awal', sub: 'Utang sebelum pembukuan dimulai', due: null as string | null, available: data.opening.available }] : []),
    ...data.bills.map((item) => ({ key: keyOf(item.id), label: item.number, sub: formatDate(item.date), due: item.due_date, available: item.available })),
  ] : []

  function fillAutomatically() {
    let left = limit
    const next: Record<string, number | null> = {}
    for (const row of rows) { const part = Math.min(left, row.available); if (part > 0) { next[row.key] = part; left -= part } }
    setAllocations(next); setError(null)
  }

  async function save() {
    const chosen = Object.entries(allocations).filter(([, value]) => value && value > 0)
    setBusy(true); setError(null)
    try {
      await request(`/api/vendor-credits/${note.id}/apply`, 'PUT', { version: note.version, allocations: chosen.map(([key, value]) => ({ billId: key === OPENING ? null : Number(key.slice(4)), amount: value })) })
      await queryClient.invalidateQueries({ queryKey: [`/api/vendor-credits/${note.id}/open`] })
      toast.success(chosen.length ? `${note.number} diterapkan.` : `Penerapan ${note.number} dilepas.`)
      onClose()
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menerapkan nota kredit pemasok.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const row = field && /^allocations\.(\d+)/.exec(field)
      setError({ message, ...(row && chosen[Number(row[1])] ? { key: chosen[Number(row[1])]![0] } : {}) })
    } finally { setBusy(false) }
  }

  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void save()} wide submitLabel="Terapkan"
    title={`Terapkan ${note.number}`} description={`Kurangi tagihan pemasok dengan nota kredit pemasok ini. Sisa yang bisa diterapkan: ${format(limit)}.`}>
    {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    {items.isPending ? <Skeleton className="h-32 w-full" />
      : items.error ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{items.error.message}</AlertDescription></Alert>
      : rows.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Pemasok ini tidak punya tagihan yang belum lunas.</p>
      : <div className="space-y-2">
        <div className="flex justify-end"><Button type="button" size="sm" variant="outline" onClick={fillAutomatically}><Wand2 />Terapkan otomatis</Button></div>
        <div className="rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead className="w-14">Lunas</TableHead><TableHead>Tagihan</TableHead><TableHead className="hidden sm:table-cell">Jatuh tempo</TableHead><TableHead className="text-right">Sisa</TableHead><TableHead className="w-40 text-right">Dikurangi</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((row) => {
                const value = allocations[row.key] ?? null
                return <TableRow key={row.key} className={cn(error?.key === row.key && 'bg-destructive/5')}>
                  <TableCell><Checkbox aria-label={`Lunasi ${row.label}`} checked={value === row.available && row.available > 0} onCheckedChange={(checked) => setAllocations((current) => ({ ...current, [row.key]: checked ? row.available : null }))} /></TableCell>
                  <TableCell><span className="font-medium">{row.label}</span><p className="text-xs text-muted-foreground">{row.sub}</p></TableCell>
                  <TableCell className="hidden whitespace-nowrap sm:table-cell">{row.due ? formatDate(row.due) : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(row.available)}</TableCell>
                  <TableCell><NumberInput value={value} decimals={decimals} min={0} max={row.available} aria-label={`Dikurangi untuk ${row.label}`} aria-invalid={error?.key === row.key}
                    onChange={(next) => { setAllocations((current) => ({ ...current, [row.key]: next })); setError(null) }} /></TableCell>
                </TableRow>
              })}
            </TableBody>
            <TableFooter><TableRow><TableCell colSpan={4}>Diterapkan</TableCell><TableCell className={cn('text-right tabular-nums', total > limit && 'text-destructive')}>{format(total)}</TableCell></TableRow></TableFooter>
          </Table>
        </div>
        {total > limit && <p className="text-sm text-destructive">Melebihi sisa nota kredit pemasok ({format(limit)}).</p>}
      </div>}
  </FormSheet>
}

/** "Terima pengembalian dana": the vendor pays back part of what is left of a credit, into a cash or bank account. */
export function RefundSheet({ note, open, onClose }: { note: VendorCredit; open: boolean; onClose: () => void }) {
  const { decimals, format } = useMoney()
  const { data: books } = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'], enabled: open }).data?.items ?? []
  const receivingAccounts = accounts.filter((account) => account.active && account.children === 0 && (account.type === 'cash' || account.type === 'bank')).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const [date, setDate] = useState('')
  const [account, setAccount] = useState<ComboboxOption | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [reference, setReference] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setDate(books?.today ?? ''); setAmount(note.balance); setReference(''); setError(null)
    const first = receivingAccounts.find((candidate) => candidate.type === 'cash') ?? receivingAccounts[0]
    setAccount(first ? accountOption(first) : null)
  }, [open, note.id, note.version, receivingAccounts.length])

  async function save() {
    if (!account) return setError({ field: 'accountId', message: 'Pilih akun kas atau bank.' })
    setBusy(true); setError(null)
    try {
      await request(`/api/vendor-credits/${note.id}/refunds`, 'POST', { date, accountId: Number(account.value), amount: amount ?? 0, reference })
      toast.success(`Pengembalian ${format(amount ?? 0)} dari pemasok dicatat.`)
      onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal mencatat pengembalian.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={amount !== note.balance || reference !== ''} busy={busy} onSubmit={() => void save()} submitLabel="Catat pengembalian"
    title={`Terima pengembalian ${note.number}`} description={`Uang diterima dari ${note.contact_name}. Sisa nota kredit pemasok: ${format(note.balance)}.`}>
    {error && !['date', 'accountId', 'amount', 'reference'].includes(error.field ?? '') && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="refund-date" label="Tanggal" error={on('date')}>
      <Input id="refund-date" type="date" value={date} aria-invalid={!!on('date')} onChange={(event) => setDate(event.target.value)} />
    </Field>
    <Field id="refund-account" label="Diterima di" error={on('accountId')} hint="Akun kas atau bank tempat uang masuk.">
      <Combobox id="refund-account" value={account} onChange={setAccount} placeholder="Pilih akun kas atau bank" invalid={!!on('accountId')}
        search={async (q) => receivingAccounts.filter((candidate) => !q.trim() || `${candidate.code} ${candidate.name}`.toLowerCase().includes(q.trim().toLowerCase())).map(accountOption)} />
    </Field>
    <Field id="refund-amount" label="Jumlah" error={on('amount')}>
      <NumberInput id="refund-amount" value={amount} decimals={decimals} min={1} max={note.balance} aria-invalid={!!on('amount')} onChange={setAmount} />
    </Field>
    <Field id="refund-reference" label="Referensi (opsional)" error={on('reference')}>
      <Input id="refund-reference" value={reference} maxLength={100} placeholder="No. transfer" onChange={(event) => setReference(event.target.value)} />
    </Field>
  </FormSheet>
}
