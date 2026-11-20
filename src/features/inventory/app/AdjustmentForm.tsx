/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage } from '@/ui/FormPage'
import { LineEditor, type LineColumn, type LineRow } from '@/ui/line-editor/LineEditor'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { accountType } from '@/features/ledger/account-types'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ItemHit } from '@/features/items/contract'
import { ADJUSTMENT_REASONS, type Adjustment, type AdjustmentInput, type AdjustmentKind } from '../contract'

/** `change` is the quantity change (signed, thousandths) of a quantity adjustment; `value` the typed value: an increase's total value (optional), or a revaluation's signed change. */
type Row = LineRow & { item: ComboboxOption | null; change: number | null; value: number | null }
type Header = { number: string; date: string; kind: AdjustmentKind; reason: string; memo: string; accountId: number | null }
type Errors = Partial<Record<keyof Header | 'form' | 'lines', string>>

let nextKey = 0
const newRow = (): Row => ({ key: `row-${++nextKey}`, item: null, change: null, value: null })
const rowsOf = (adjustment: Adjustment | undefined): Row[] => adjustment
  ? adjustment.lines.map((line) => ({ ...newRow(), item: { value: String(line.item_id), label: line.item_name }, change: line.quantity_change || null, value: line.value_change }))
  : []
const isEmpty = (row: Row) => !row.item && !row.change && !row.value
const snapshot = (header: Header, rows: Row[]) => JSON.stringify([header, rows.filter((row) => !isEmpty(row)).map(({ item, change, value }) => [item?.value, change, value])])

/**
 * The adjustment form page. A quantity adjustment: per item the quantity that comes in (+) or goes out (−), an increase
 * optionally with its total value (else it enters at the average cost). A value adjustment: per item the value that is
 * added (+) or taken off (−). The other side posts to the chosen account (default: the one on Pengelolaan → Persediaan).
 */
export function AdjustmentForm({ adjustment }: { adjustment?: Adjustment }) {
  const navigate = useNavigate()
  const { data: books } = useBooksState()
  const { decimals } = useMoney()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const settings = useQuery<{ adjustmentAccountId: number | null; adjustmentFallbackId: number | null }>({ queryKey: ['/api/admin/inventory/accounts'], retry: false }).data
  const initialHeader: Header = { number: adjustment?.number ?? '', date: adjustment?.date ?? books?.today ?? '', kind: adjustment?.kind ?? 'quantity', reason: adjustment?.reason ?? '', memo: adjustment?.memo ?? '', accountId: adjustment?.account_id ?? null }
  const [header, setHeader] = useState<Header>(initialHeader)
  const [rows, setRows] = useState<Row[]>(() => rowsOf(adjustment))
  const [saved, setSaved] = useState(() => snapshot(initialHeader, rowsOf(adjustment)))
  const [errors, setErrors] = useState<Errors>({})
  const [lineErrors, setLineErrors] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState(false)

  const filled = rows.filter((row) => !isEmpty(row))
  const dirty = snapshot(header, rows) !== saved
  const valueKind = header.kind === 'value'
  const counter = accounts.find((account) => account.id === (header.accountId ?? settings?.adjustmentAccountId ?? settings?.adjustmentFallbackId ?? -1)) ?? null

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function changeRows(next: Row[]) {
    setRows(next)
    if (lineErrors.size) {
      const changed = new Set(next.filter((row, i) => rows[i] !== row).map((row) => row.key))
      setLineErrors(new Map([...lineErrors].filter(([key]) => !changed.has(key))))
    }
  }

  const searchItems = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q })}`)).items.filter((hit) => hit.kind === 'inventory').map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const searchAccounts = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return accounts.filter((account) => account.active && account.children === 0 && ['expense', 'income'].includes(accountType(account.type)?.root ?? ''))
      .filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }

  const columns: LineColumn<Row>[] = [
    { id: 'item', header: 'Barang', width: 'minmax(14rem, 2fr)', wideOnCard: true, cell: (row, update) =>
      <Combobox value={row.item} onChange={(item) => update({ item })} search={searchItems} placeholder="Pilih barang" aria-label="Barang" invalid={lineErrors.has(row.key) && !row.item} /> },
    ...(valueKind ? [] : [{ id: 'change', header: 'Jumlah (+ masuk, − keluar)', width: '11rem', align: 'right' as const, cell: (row: Row, update: (patch: Partial<Row>) => void) =>
      <NumberInput value={row.change} decimals={3} trimZeros aria-label="Perubahan jumlah" inputClassName="text-right" onChange={(change) => update({ change, ...(change !== null && change < 0 ? { value: null } : {}) })} /> }]),
    { id: 'value', header: valueKind ? 'Perubahan nilai (+ naik, − turun)' : 'Nilai barang masuk (opsional)', width: '12rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.value} decimals={decimals} min={valueKind ? undefined : 0} aria-label="Nilai" inputClassName="text-right" disabled={!valueKind && (row.change === null || row.change <= 0)}
        placeholder={valueKind ? undefined : 'rata-rata'} onChange={(value) => update({ value })} /> },
  ]

  async function save(leave: (go: () => void) => void) {
    const missing = filled.filter((row) => !row.item)
    if (missing.length) {
      setLineErrors(new Map(missing.map((row) => [row.key, 'Pilih barang.'])))
      setErrors({ lines: 'Pilih barang di baris yang ditandai.' })
      return
    }
    const input: AdjustmentInput = {
      number: header.number, date: header.date, kind: header.kind, accountId: header.accountId, reason: header.reason, memo: header.memo, ...(adjustment ? { version: adjustment.version } : {}),
      lines: filled.map((row) => ({ itemId: Number(row.item!.value), quantityChange: valueKind ? 0 : row.change ?? 0, valueChange: valueKind ? row.value : (row.change ?? 0) > 0 ? row.value : null })),
    }
    setBusy(true); setErrors({}); setLineErrors(new Map())
    try {
      const { adjustment: result } = adjustment
        ? await request<{ adjustment: Adjustment }>(`/api/inventory/adjustments/${adjustment.id}`, 'PUT', input)
        : await request<{ adjustment: Adjustment }>('/api/inventory/adjustments', 'POST', input)
      toast.success(`${result.number} disimpan.`)
      leave(() => navigate(`/app/stock-adjustments?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan penyesuaian.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const line = field && /^lines\.(\d+)/.exec(field)
      if (line) {
        const row = filled[Number(line[1])]
        if (row) setLineErrors(new Map([[row.key, message]]))
        setErrors({ lines: `Baris ${Number(line[1]) + 1}: ${message}` })
      } else if (field === 'number' || field === 'date' || field === 'reason' || field === 'memo' || field === 'lines' || field === 'accountId') setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  return <FormPage title={adjustment ? `Ubah ${adjustment.number}` : 'Penyesuaian stok baru'}
    description="Samakan stok di pembukuan dengan hasil hitung, atau catat barang rusak dan hilang. Nilai dan jurnalnya terhitung otomatis."
    back={{ to: '/app/stock-adjustments', label: 'Penyesuaian stok' }} dirty={dirty} busy={busy} actions={[{ id: 'save', label: 'Simpan', primary: true }]}
    onCancel={() => navigate(adjustment ? `/app/stock-adjustments?view=${adjustment.id}` : '/app/stock-adjustments')}
    onAction={(_, leave) => void save(leave)}>
    {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field id="adjustment-date" label="Tanggal" error={errors.date}>
        <Input id="adjustment-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
      </Field>
      <Field id="adjustment-number" label="Nomor" error={errors.number} hint={adjustment ? undefined : 'Kosongkan untuk nomor otomatis.'}>
        <Input id="adjustment-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
      </Field>
      <Field id="adjustment-kind" label="Jenis" error={errors.kind}>
        <Select value={header.kind} onValueChange={(kind) => { edit({ kind: kind as AdjustmentKind }); setRows([]) }} disabled={!!adjustment}>
          <SelectTrigger id="adjustment-kind" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="quantity">Jumlah barang</SelectItem><SelectItem value="value">Nilai persediaan</SelectItem></SelectContent>
        </Select>
      </Field>
      <Field id="adjustment-reason" label="Alasan" error={errors.reason}>
        <Input id="adjustment-reason" list="adjustment-reasons" value={header.reason} maxLength={100} placeholder="Stok opname, rusak, hilang…" onChange={(event) => edit({ reason: event.target.value })} />
        <datalist id="adjustment-reasons">{ADJUSTMENT_REASONS.map((reason) => <option key={reason} value={reason} />)}</datalist>
      </Field>
    </div>
    <Field id="adjustment-account" label="Akun lawan" error={errors.accountId} hint="Selisihnya dicatat ke akun ini. Kosongkan untuk memakai akun di Pengelolaan → Persediaan.">
      <Combobox id="adjustment-account" value={counter ? accountOption(counter) : null} clearable placeholder="Pilih akun" search={searchAccounts}
        onChange={(option) => edit({ accountId: option ? Number(option.value) : null })} />
    </Field>
    <Field id="adjustment-memo" label="Catatan (opsional)" error={errors.memo}>
      <Textarea id="adjustment-memo" rows={2} maxLength={1000} value={header.memo} onChange={(event) => edit({ memo: event.target.value })} />
    </Field>
    <div className="space-y-2">
      <LineEditor rows={rows} onChange={changeRows} columns={columns} newRow={newRow} minRows={3} invalid={new Set(lineErrors.keys())} />
      {errors.lines ? <p className="text-sm text-destructive">{errors.lines}</p>
        : <p className="text-xs text-muted-foreground">{valueKind ? 'Nilai persediaan naik atau turun tanpa mengubah jumlah barang, misalnya untuk ongkos kirim atau bea masuk.' : 'Barang yang keluar memakai harga rata-rata. Barang yang masuk memakai harga rata-rata juga, kecuali nilainya diisi.'}</p>}
    </div>
  </FormPage>
}
