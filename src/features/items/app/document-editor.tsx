/** @jsxImportSource react */
// The lines, tax mode, document discount, adjustment, and totals of a document form, shared by the sales forms
// (invoice, estimate, receipt, credit note) and the purchase forms (bill, vendor credit, expense): their headers
// differ, this part does not. `side` says which: what the item picker offers, the default and offered accounts, and
// which tax rates apply. The totals are a preview computed with the server's own rules (`documentTotals`); the
// server recomputes them when saving.
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Input } from '@/ui/components/input'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { LineEditor, type LineColumn, type LineRow } from '@/ui/line-editor/LineEditor'
import { NumberInput } from '@/ui/NumberInput'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { accountOption } from '@/features/ledger/app/account-picker'
import { useMoney } from '@/features/ledger/app/ui'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { documentTotals, type DiscountKind, type DocLineInput, type DocumentLine, type DocumentTotals } from '@/features/ledger/documents'
import type { Side } from '../document-lines'
import type { Item, ItemHit } from '../contract'
import { QuickItemSheet } from './QuickItemSheet'
import { useItemLookups } from './item-lookups'

type Tax = { id: number; name: string; rate: number }
type Row = LineRow & {
  item: ComboboxOption | null; description: string; account: ComboboxOption | null; quantity: number | null; unitPrice: number | null; discountRate: number | null; tax: Tax | null
  /** The item is an inventory item (its stock moves). */
  inventory: boolean
  /** Credits: the goods go back ("kembalikan ke stok"); false only lowers the amount. */
  restock: boolean
}

/** What the editor starts from: the lines and settings of a document being edited or duplicated. */
export type EditorSource = { lines: DocumentLine[]; prices_include_tax: boolean; discount_kind: DiscountKind; discount_value: number; adjustment: number }
export type FieldErrors = { discountValue?: string; adjustment?: string; lines?: string }

let nextKey = 0
const isEmpty = (row: Row) => !row.item && !row.description && !row.unitPrice

/** The "code name" an item stores for its account, as an option. */
function accountFromName(id: number, text: string | null): ComboboxOption | null {
  if (!text) return null
  const [code = '', ...name] = text.split(' ')
  return { value: String(id), label: name.join(' ') || code, hint: code }
}

/** What differs between the sides: wording, the accounts a line may use, the tax rates that apply, and the item's own fields. */
const SIDES = {
  sell: { account: 'Akun pendapatan', rootType: 'income', refusedTax: 'input', purpose: 'sell' },
  buy: { account: 'Akun biaya', rootType: 'expense', refusedTax: 'output', purpose: 'buy' },
} as const

/**
 * `restock`: the lines of an inventory item have a "kembalikan ke stok" checkbox (credit notes and vendor credits).
 * `outbound`: the document takes goods out of stock (invoice, receipt, vendor credit): its inventory lines show "Tersedia"
 * once the form tells the editor its date (`setStockContext`).
 */
export function useDocumentEditor(source?: EditorSource, side: Side = 'sell', options: { restock?: boolean; outbound?: boolean } = {}) {
  const { decimals, format } = useMoney()
  const lookups = useItemLookups()
  const kind = SIDES[side]
  const defaultAccount = side === 'sell' ? lookups.defaultSell : lookups.defaultCost
  const accountChoices = side === 'sell' ? lookups.income : lookups.cost
  const defaultTax = lookups.taxes.find((tax) => tax.is_default && tax.active && tax.kind !== kind.refusedTax)
  const taxOptions = lookups.taxes.filter((tax) => tax.active && tax.kind !== kind.refusedTax)

  const makeRow = (): Row => ({
    key: `row-${++nextKey}`, item: null, description: '', quantity: 1000, unitPrice: null, discountRate: null, inventory: false, restock: true,
    account: defaultAccount ? accountOption(defaultAccount) : null,
    tax: defaultTax ? { id: defaultTax.id, name: defaultTax.name, rate: defaultTax.rate } : null,
  })
  const rowsOf = (from: EditorSource | undefined): Row[] => from ? from.lines.map((line) => ({
    key: `row-${++nextKey}`, item: line.item_id ? { value: String(line.item_id), label: line.item_name ?? line.description } : null, description: line.description,
    account: accountOption({ id: line.account_id, code: line.account_code, name: line.account_name, type: kind.rootType }), quantity: line.quantity, unitPrice: line.unit_price,
    discountRate: line.discount_rate || null, tax: line.tax_rate_id ? { id: line.tax_rate_id, name: line.tax_name ?? '', rate: line.tax_rate } : null,
    inventory: line.item_kind === 'inventory', restock: line.restock !== false,
  })) : []

  const [rows, setRows] = useState<Row[]>(() => rowsOf(source))
  const [inclusive, setInclusive] = useState(source?.prices_include_tax ?? false)
  const [discountKind, setDiscountKind] = useState<DiscountKind>(source?.discount_kind ?? 'percent')
  const [discountValue, setDiscountValue] = useState<number | null>(source?.discount_value || null)
  const [adjustment, setAdjustment] = useState<number | null>(source?.adjustment || null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [lineErrors, setLineErrors] = useState<Map<string, string>>(new Map())
  const [creatingItem, setCreatingItem] = useState<string | null>(null)
  const pendingItem = useRef<((option: ComboboxOption | null) => void) | null>(null)

  const [stockContext, setStockContext] = useState<{ date: string; exclude: string | null } | null>(null)
  const stockItems = useMemo(() => [...new Set(rows.flatMap((row) => (row.inventory && row.item ? [Number(row.item.value)] : [])))].sort((a, b) => a - b), [rows])
  const availability = useQuery({
    queryKey: ['/api/inventory/availability', stockItems.join(','), stockContext?.date, stockContext?.exclude],
    enabled: !!options.outbound && stockContext !== null && stockItems.length > 0,
    queryFn: () => request<{ items: Record<string, number> }>(`/api/inventory/availability?${new URLSearchParams({ items: stockItems.join(','), date: stockContext!.date, ...(stockContext!.exclude ? { exclude: stockContext!.exclude } : {}) })}`),
  })
  /** What an inventory line may still take out: the item's availability less what the lines above it take. Null when it is not known or the line moves no goods. */
  const availableFor = (row: Row): number | null => {
    if (!options.outbound || !row.inventory || !row.restock || !row.item) return null
    const base = availability.data?.items[row.item.value]
    if (base === undefined) return null
    const above = rows.slice(0, rows.indexOf(row)).filter((other) => other.item?.value === row.item!.value && other.inventory && other.restock).reduce((sum, other) => sum + (other.quantity ?? 0), 0)
    return Math.max(0, base - above)
  }

  const filled = rows.filter((row) => !isEmpty(row))
  const preview: { totals: DocumentTotals } | { problem: string } = useMemo(() => {
    try {
      return { totals: documentTotals(filled.map((row) => ({ quantity: row.quantity ?? 0, unitPrice: row.unitPrice ?? 0, discountRate: row.discountRate ?? 0, taxRate: row.tax?.rate ?? 0 })),
        { inclusive, discountKind, discountValue: discountValue ?? 0, adjustment: adjustment ?? 0 }) }
    } catch (error) { return { problem: error instanceof RangeError ? error.message : 'Total tidak bisa dihitung.' } }
  }, [filled, inclusive, discountKind, discountValue, adjustment])
  const totals = 'totals' in preview ? preview.totals : null

  function patchRow(key: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
    setLineErrors((current) => { if (!current.has(key)) return current; const next = new Map(current); next.delete(key); return next })
  }

  function changeRows(next: Row[]) {
    setRows(next)
    setFieldErrors((current) => ({ ...current, lines: undefined }))
    if (lineErrors.size) {
      const changed = new Set(next.filter((row, i) => rows[i] !== row).map((row) => row.key))
      setLineErrors(new Map([...lineErrors].filter(([key]) => !changed.has(key))))
    }
  }

  function fillFromItem(key: string, item: Item) {
    const own = side === 'sell'
      ? { tax: item.sell_tax_id, description: item.sell_description, price: item.sell_price, account: item.sell_account_id, accountName: item.sell_account_name }
      : { tax: item.purchase_tax_id, description: item.purchase_description, price: item.cost_price, account: item.cost_account_id, accountName: item.cost_account_name }
    const tax = own.tax ? lookups.taxes.find((candidate) => candidate.id === own.tax) : undefined
    const stockAccount = side === 'buy' && item.kind === 'inventory' ? accountFromName(item.inventory_account_id ?? 0, item.inventory_account_name) : null
    patchRow(key, {
      item: { value: String(item.id), label: item.name }, description: own.description || item.name, unitPrice: own.price, inventory: item.kind === 'inventory', restock: true,
      // Goods bought sit on the item's inventory account, which the line cannot change.
      ...(stockAccount ? { account: stockAccount } : own.account ? { account: accountFromName(own.account, own.accountName) } : {}),
      ...(tax ? { tax: { id: tax.id, name: tax.name, rate: tax.rate } } : {}),
    })
  }

  async function chooseItem(key: string, option: ComboboxOption | null) {
    if (!option) return patchRow(key, { item: null, inventory: false, restock: true })
    patchRow(key, { item: option })
    try { fillFromItem(key, await request<Item>(`/api/items/${option.value}`)) } catch { toast.error('Detail barang tidak bisa dimuat. Isi harga dan akun manual.') }
  }

  const searchItems = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q, purpose: kind.purpose })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description, hint: format(side === 'sell' ? hit.sell_price : hit.cost_price) }))
  const searchAccounts = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return accountChoices.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const searchTaxes = async (q: string): Promise<ComboboxOption[]> => {
    const words = q.trim().toLowerCase()
    return taxOptions.filter((tax) => !words || tax.name.toLowerCase().includes(words)).map((tax) => ({ value: String(tax.id), label: tax.name, hint: formatPercent(tax.rate) }))
  }

  /** Goods going back to the vendor leave the inventory account; with the box off the line credits the item's cost of goods sold instead. */
  async function toggleRestock(row: Row, update: (patch: Partial<Row>) => void, restock: boolean) {
    update({ restock })
    if (side !== 'buy' || !row.item) return
    try {
      const item = await request<Item>(`/api/items/${row.item.value}`)
      const account = restock ? accountFromName(item.inventory_account_id ?? 0, item.inventory_account_name) : accountFromName(item.cogs_account_id ?? 0, item.cogs_account_name)
      if (account) patchRow(row.key, { account })
    } catch { toast.error('Detail barang tidak bisa dimuat.') }
  }

  const restockColumn: LineColumn<Row> = { id: 'restock', header: 'Ke stok', width: '5.5rem', cell: (row, update) => row.inventory
    ? <div className="flex h-9 items-center"><Checkbox checked={row.restock} aria-label="Kembalikan ke stok" onCheckedChange={(checked) => void toggleRestock(row, update, checked === true)} /></div> : null }

  const columns: LineColumn<Row>[] = [
    { id: 'item', header: 'Barang / jasa', width: 'minmax(12rem, 1.6fr)', wideOnCard: true, cell: (row) =>
      <Combobox value={row.item} onChange={(option) => void chooseItem(row.key, option)} search={searchItems} placeholder="Pilih (opsional)" aria-label="Barang atau jasa" clearable
        createLabel="Buat barang" onCreate={(text) => new Promise<ComboboxOption | null>((resolve) => { pendingItem.current = resolve; setCreatingItem(text) })} /> },
    { id: 'description', header: 'Uraian', width: 'minmax(12rem, 1.6fr)', wideOnCard: true, cell: (row, update) =>
      <Input value={row.description} maxLength={500} aria-label="Uraian" onChange={(event) => update({ description: event.target.value })} /> },
    { id: 'account', header: kind.account, width: 'minmax(11rem, 1.3fr)', wideOnCard: true, cell: (row, update) =>
      <Combobox value={row.account} onChange={(account) => update({ account })} search={searchAccounts} placeholder="Pilih akun" aria-label={kind.account} invalid={lineErrors.has(row.key) && !row.account}
        disabled={side === 'buy' && row.inventory} /> },
    ...(options.restock ? [restockColumn] : []),
    { id: 'quantity', header: 'Jml', width: '6rem', align: 'right', cell: (row, update) => {
      const left = availableFor(row)
      return <div>
        <NumberInput value={row.quantity} decimals={3} trimZeros min={1} aria-label="Jumlah" onChange={(quantity) => update({ quantity })} />
        {left !== null && <p className={cn('mt-0.5 text-right text-[11px] leading-tight', (row.quantity ?? 0) > left ? 'text-destructive' : 'text-muted-foreground')}>Tersedia: {formatQuantity(left)}</p>}
      </div>
    } },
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

  return {
    rows, filled, totals, preview, columns, makeRow, changeRows, inclusive, setInclusive, discountKind, setDiscountKind, discountValue, setDiscountValue, adjustment, setAdjustment,
    setStockContext, fieldErrors, setFieldErrors, lineErrors, creatingItem, setCreatingItem, pendingItem,
    /** What makes the form dirty, to compare with `snapshot()` taken when it was loaded. */
    snapshot: () => JSON.stringify([inclusive, discountKind, discountValue, adjustment, filled.map(({ item, description, account, quantity, unitPrice, discountRate, tax, restock }) => [item?.value, description, account?.value, quantity, unitPrice, discountRate, tax?.id, restock])]),
    /** The snapshot of a source, for the form's starting point. */
    initialSnapshot: () => JSON.stringify([source?.prices_include_tax ?? false, source?.discount_kind ?? 'percent', source?.discount_value || null, source?.adjustment || null,
      rowsOf(source).filter((row) => !isEmpty(row)).map(({ item, description, account, quantity, unitPrice, discountRate, tax, restock }) => [item?.value, description, account?.value, quantity, unitPrice, discountRate, tax?.id, restock])]),
    /** The lines and totals settings as the API takes them; a message (and the editor's error) when there is none or an account is missing. */
    body(): { lines: DocLineInput[]; pricesIncludeTax: boolean; discountKind: DiscountKind; discountValue: number; adjustment: number } | { error: string } {
      if (filled.length === 0) { setFieldErrors({ lines: 'Isi minimal satu baris.' }); return { error: 'lines' } }
      const missing = filled.filter((row) => !row.account)
      if (missing.length) {
        setLineErrors(new Map(missing.map((row) => [row.key, 'Pilih akun.'])))
        setFieldErrors({ lines: `Pilih ${kind.account.toLowerCase()} di baris yang ditandai.` })
        return { error: 'account' }
      }
      return {
        pricesIncludeTax: inclusive, discountKind, discountValue: discountValue ?? 0, adjustment: adjustment ?? 0,
        lines: filled.map((row) => ({ itemId: row.item ? Number(row.item.value) : null, description: row.description, accountId: Number(row.account!.value), quantity: row.quantity ?? 0, unitPrice: row.unitPrice ?? 0, discountRate: row.discountRate ?? 0, taxRateId: row.tax?.id ?? null, ...(options.restock && row.inventory && !row.restock ? { restock: false } : {}) })),
      }
    },
    /** Shows a server refusal about the lines or totals; false when it is about something else. */
    showError(field: string | undefined, message: string): boolean {
      const line = field && /^lines\.(\d+)/.exec(field)
      if (line) {
        const row = filled[Number(line[1])]
        if (row) setLineErrors(new Map([[row.key, message]]))
        setFieldErrors({ lines: `Baris ${Number(line[1]) + 1}: ${message}` })
        return true
      }
      if (field === 'lines' || field === 'discountValue' || field === 'adjustment') { setFieldErrors({ [field]: message }); return true }
      return false
    },
    clearErrors() { setFieldErrors({}); setLineErrors(new Map()) },
    /** Empties the lines and settings (after "Simpan & buat baru"). */
    reset() { setRows([]); setInclusive(false); setDiscountKind('percent'); setDiscountValue(null); setAdjustment(null); setFieldErrors({}); setLineErrors(new Map()) },
  }
}

export type DocumentEditor = ReturnType<typeof useDocumentEditor>

/** The switch "Harga sudah termasuk pajak". */
export function InclusiveSwitch({ editor, id }: { editor: DocumentEditor; id: string }) {
  return <div className="flex items-end gap-2 pb-2">
    <Switch id={id} checked={editor.inclusive} onCheckedChange={editor.setInclusive} />
    <Label htmlFor={id}>Harga sudah termasuk pajak</Label>
  </div>
}

/** The line editor with its hint or error. The grid scrolls inside its own box instead of stretching the page. */
export function LinesSection({ editor }: { editor: DocumentEditor }) {
  // w-0 min-w-full: the wide grid scrolls inside this box instead of stretching the whole page; relative and overflow-x-clip keep its screen-reader-only labels from widening it.
  return <div className="relative w-0 min-w-full space-y-2 overflow-x-clip">
    <LineEditor rows={editor.rows} onChange={editor.changeRows} columns={editor.columns} newRow={editor.makeRow} minRows={3} invalid={new Set(editor.lineErrors.keys())} />
    {editor.fieldErrors.lines ? <p className="text-sm text-destructive">{editor.fieldErrors.lines}</p> : <p className="text-xs text-muted-foreground">Tab pindah antar kolom, Enter turun satu baris, Ctrl/⌘+Backspace menghapus baris.</p>}
  </div>
}

/** Subtotal, discount, tax per rate, adjustment, and total. */
export function TotalsPanel({ editor }: { editor: DocumentEditor }) {
  const { decimals, format } = useMoney()
  const { totals, preview, fieldErrors } = editor
  return <div className="space-y-2 rounded-lg border p-4 text-sm">
    <Total label="Subtotal" value={totals ? format(totals.subtotal) : '—'} />
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">Diskon</span>
        <Select value={editor.discountKind} onValueChange={(next) => { editor.setDiscountKind(next as DiscountKind); editor.setDiscountValue(null) }}>
          <SelectTrigger size="sm" className="w-20" aria-label="Jenis diskon"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="percent">%</SelectItem><SelectItem value="amount">Rp</SelectItem></SelectContent>
        </Select>
        <NumberInput className="w-32" value={editor.discountValue} decimals={editor.discountKind === 'percent' ? 2 : decimals} trimZeros={editor.discountKind === 'percent'} min={0} max={editor.discountKind === 'percent' ? 10000 : undefined}
          aria-label="Diskon dokumen" aria-invalid={!!fieldErrors.discountValue} onChange={(value) => { editor.setDiscountValue(value); editor.setFieldErrors((current) => ({ ...current, discountValue: undefined })) }} />
      </div>
      <span className="text-right tabular-nums">{totals && totals.discountTotal > 0 ? `−${format(totals.discountTotal)}` : '—'}</span>
      {fieldErrors.discountValue && <p className="col-span-2 text-xs text-destructive">{fieldErrors.discountValue}</p>}
    </div>
    {totals && totals.groups.length > 0 && <Total label={editor.inclusive ? 'Dasar pengenaan pajak (di luar pajak)' : 'Dasar pengenaan pajak'} value={format(totals.netTotal)} />}
    {totals?.groups.map((group) => <Total key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4">
      <span className="text-muted-foreground">Penyesuaian</span>
      <NumberInput className="w-40" value={editor.adjustment} decimals={decimals} aria-label="Penyesuaian" aria-invalid={!!fieldErrors.adjustment} onChange={(value) => { editor.setAdjustment(value); editor.setFieldErrors((current) => ({ ...current, adjustment: undefined })) }} />
      {fieldErrors.adjustment && <p className="col-span-2 text-xs text-destructive">{fieldErrors.adjustment}</p>}
    </div>
    <div className={cn('border-t pt-2', !totals && 'text-destructive')}>
      {totals ? <Total label="Total" value={format(totals.total)} strong /> : <p>{'problem' in preview ? preview.problem : ''}</p>}
    </div>
  </div>
}

/** The create sheet the item picker opens; render once next to the form. */
export function DocumentDialogs({ editor }: { editor: DocumentEditor }) {
  return <QuickItemSheet open={editor.creatingItem !== null} initialName={editor.creatingItem ?? ''}
    onCreated={(created) => { editor.pendingItem.current?.({ value: String(created.id), label: created.name }); editor.pendingItem.current = null }}
    onClose={() => { editor.pendingItem.current?.(null); editor.pendingItem.current = null; editor.setCreatingItem(null) }} />
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex items-center justify-between gap-4', strong && 'text-base font-semibold')}>
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
}
