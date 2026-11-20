/** @jsxImportSource react */
import { Fragment, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, ClipboardPaste, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Combobox } from '@/ui/Combobox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { FormPage } from '@/ui/FormPage'
import { NumberInput } from '@/ui/NumberInput'
import { parseNumber } from '@/ui/number'
import { EmptyState } from '@/ui/page'
import { PasteImport, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/PasteImport'
import { RequestError, request } from '@/ui/shared'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'
import { accountType, ROOT_LABELS } from '../account-types'
import { ROOT_ORDER } from '../account-tree'
import type { Account, OpeningBalances as Opening, OpeningLine } from '../contract'
import type { ContactHit } from '@/features/contacts/contract'
import type { OpeningStock } from '@/features/inventory/contract'
import type { ItemHit } from '@/features/items/contract'
import { formatDate, useMoney } from './ui'

type Amounts = Map<number, { debit: number | null; credit: number | null }>

/** Receivable and payable balances are kept per customer and vendor (R-LEDGER-3), in their own sections below the accounts. */
const CONTACT_TYPES = new Set(['accounts-receivable', 'accounts-payable'])

/** One customer's or vendor's balance on the system receivable or payable account. */
type ContactRow = { contactId: number; accountId: number; name: string; kind: 'customer' | 'vendor'; debit: number | null; credit: number | null }
const SIDES = [
  { kind: 'customer' as const, systemKey: 'receivable', title: 'Piutang usaha per pelanggan', add: 'Tambah pelanggan…' },
  { kind: 'vendor' as const, systemKey: 'payable', title: 'Hutang usaha per pemasok', add: 'Tambah pemasok…' },
]

/** One inventory item's opening stock: quantity in thousandths, value in the money's minor unit. */
type StockRow = { itemId: number; name: string; code: string | null; unit: string | null; quantity: number | null; value: number | null }
const stockKey = (rows: readonly Pick<StockRow, 'itemId' | 'quantity' | 'value'>[]) => JSON.stringify(rows.filter((row) => row.quantity).map((row) => [row.itemId, row.quantity, row.value ?? 0]).sort((a, b) => a[0]! - b[0]!))

const PASTE_FIELDS: ImportField[] = [
  { id: 'code', label: 'Kode', required: true, aliases: ['kode akun', 'no akun', 'akun'] },
  { id: 'debit', label: 'Debit', aliases: ['saldo debit'] },
  { id: 'credit', label: 'Kredit', aliases: ['saldo kredit'] },
]

/** /app/opening-balances: waits for the accounts and the saved balances, then shows the form for that version. */
export default function OpeningBalancesPage() {
  const opening = useQuery<Opening>({ queryKey: ['/api/ledger/opening-balances'] })
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const stock = useQuery<OpeningStock>({ queryKey: ['/api/inventory/opening-stock'] })
  if (opening.isPending || accounts.isPending || stock.isPending) return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-4 w-96 max-w-full" />{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
  const error = opening.error ?? accounts.error ?? stock.error
  if (error || !opening.data || !accounts.data || !stock.data) return <EmptyState title="Gagal memuat saldo awal." description={error?.message} action={<Button variant="outline" onClick={() => { void opening.refetch(); void accounts.refetch(); void stock.refetch() }}>Coba lagi</Button>} />
  return <OpeningForm key={`${opening.data.version ?? 'new'}:${stock.data.version ?? 'new'}`} opening={opening.data} accounts={accounts.data.items} stock={stock.data} />
}

function OpeningForm({ opening, accounts, stock }: { opening: Opening; accounts: Account[]; stock: OpeningStock }) {
  const { decimals, format } = useMoney()
  const mobile = useIsMobile()
  const initial = useMemo<Amounts>(() => new Map(opening.lines.filter((line) => line.contactId === null).map((line) => [line.accountId, { debit: line.debit || null, credit: line.credit || null }])), [opening])
  const [amounts, setAmounts] = useState<Amounts>(initial)
  const [contactRows, setContactRows] = useState<ContactRow[]>(() => opening.lines.flatMap((line) => {
    const contact = opening.contacts.find((c) => c.id === line.contactId)
    return contact ? [{ contactId: contact.id, accountId: line.accountId, name: contact.display_name, kind: contact.kind, debit: line.debit || null, credit: line.credit || null }] : []
  }))
  const [stockRows, setStockRows] = useState<StockRow[]>(() => stock.lines.map((line) => ({ itemId: line.itemId, name: line.name, code: line.code, unit: line.unit_name, quantity: line.quantity, value: line.value })))
  const [query, setQuery] = useState('')
  const [filledOnly, setFilledOnly] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bad, setBad] = useState<string | null>(null)

  const saved = new Set(opening.lines.filter((line) => line.contactId === null).map((line) => line.accountId))
  // Inventory accounts have no plain row: stock fills them, item by item (a row saved before stock existed stays, to be removed).
  const rows = accounts.filter((account) => saved.has(account.id) || (account.active && account.children === 0 && !CONTACT_TYPES.has(account.type) && account.type !== 'inventory' && account.id !== opening.equityAccountId))
  const equity = accounts.find((account) => account.id === opening.equityAccountId)
  const accountLines: OpeningLine[] = rows.flatMap((account) => {
    const value = amounts.get(account.id)
    return value && (value.debit || value.credit) ? [{ accountId: account.id, contactId: null, debit: value.debit ?? 0, credit: value.credit ?? 0 }] : []
  })
  const filledContacts = contactRows.filter((row) => row.debit || row.credit)
  const lines: OpeningLine[] = [...accountLines, ...filledContacts.map((row) => ({ accountId: row.accountId, contactId: row.contactId, debit: row.debit ?? 0, credit: row.credit ?? 0 }))]
  const stockValue = stockRows.reduce((sum, row) => sum + (row.quantity ? row.value ?? 0 : 0), 0)
  const debit = lines.reduce((sum, line) => sum + line.debit, 0) + stockValue
  const credit = lines.reduce((sum, line) => sum + line.credit, 0)
  const difference = debit - credit
  const key = (list: OpeningLine[]) => JSON.stringify([...list].sort((a, b) => a.accountId - b.accountId || (a.contactId ?? 0) - (b.contactId ?? 0)))
  const linesDirty = key(lines) !== key(opening.lines)
  const stockDirty = stockKey(stockRows) !== stockKey(stock.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, value: line.value })))
  const dirty = linesDirty || stockDirty

  const words = query.trim().toLowerCase()
  const shown = rows.filter((account) => (!words || `${account.code} ${account.name}`.toLowerCase().includes(words)) && (!filledOnly || accountLines.some((line) => line.accountId === account.id)))
  const sections = ROOT_ORDER.map((root) => ({ root, rows: shown.filter((account) => accountType(account.type)?.root === root).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })) }))
    .filter((section) => section.rows.length > 0)

  function set(accountId: number, side: 'debit' | 'credit', value: number | null) {
    const next = new Map(amounts)
    next.set(accountId, side === 'debit' ? { debit: value || null, credit: value ? null : next.get(accountId)?.credit ?? null } : { credit: value || null, debit: value ? null : next.get(accountId)?.debit ?? null })
    setAmounts(next)
    if (bad === `a:${accountId}`) { setBad(null); setError(null) }
  }

  function setContact(contactId: number, side: 'debit' | 'credit', value: number | null) {
    setContactRows(contactRows.map((row) => row.contactId !== contactId ? row
      : side === 'debit' ? { ...row, debit: value || null, credit: value ? null : row.credit } : { ...row, credit: value || null, debit: value ? null : row.debit }))
    if (bad === `c:${contactId}`) { setBad(null); setError(null) }
  }

  async function addContact(kind: 'customer' | 'vendor', accountId: number, hit: ContactHit) {
    if (contactRows.some((row) => row.contactId === hit.id)) return toast.info(`${hit.label} sudah ada di daftar.`)
    setContactRows([...contactRows, { contactId: hit.id, accountId, name: hit.label, kind, debit: null, credit: null }])
  }

  function setStock(itemId: number, field: 'quantity' | 'value', value: number | null) {
    setStockRows(stockRows.map((row) => row.itemId === itemId ? { ...row, [field]: value } : row))
    if (bad === `s:${itemId}`) { setBad(null); setError(null) }
  }

  function addItem(hit: ItemHit) {
    if (stockRows.some((row) => row.itemId === hit.id)) return toast.info(`${hit.label} sudah ada di daftar.`)
    setStockRows([...stockRows, { itemId: hit.id, name: hit.label, code: null, unit: null, quantity: null, value: null }])
  }

  async function save() {
    setBusy(true); setError(null); setBad(null)
    let step: 'lines' | 'stock' = 'lines'
    try {
      // The balances first (their refusals are the common ones), then the stock under the journal's new version.
      let version = opening.version
      if (linesDirty) version = (await request<Opening>('/api/ledger/opening-balances', 'PUT', { version, lines })).version
      step = 'stock'
      if (stockDirty) {
        const filled = stockRows.filter((row) => row.quantity)
        await request('/api/inventory/opening-stock', 'PUT', { version, lines: filled.map((row) => ({ itemId: row.itemId, quantity: row.quantity, value: row.value ?? 0 })) })
      }
      toast.success('Saldo awal disimpan dan diposting.')
    } catch (problem) {
      if (step === 'stock') {
        const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
        const index = field && /^lines\.(\d+)/.exec(field)
        const row = index ? stockRows.filter((r) => r.quantity)[Number(index[1])] : undefined
        setBad(row ? `s:${row.itemId}` : null)
        setError(`${row ? `${row.name}: ` : ''}${problem instanceof Error ? problem.message : 'Gagal menyimpan stok awal.'}${linesDirty ? ' Saldo akun sudah tersimpan.' : ''}`)
        return
      }
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const index = field && /^lines\.(\d+)/.exec(field)
      const line = index ? lines[Number(index[1])] : undefined
      const account = line && line.contactId === null ? rows.find((row) => row.id === line.accountId) : undefined
      const contact = line && line.contactId !== null ? contactRows.find((row) => row.contactId === line.contactId) : undefined
      setBad(account ? `a:${account.id}` : contact ? `c:${contact.contactId}` : null)
      setError(`${account ? `${account.code} ${account.name}: ` : contact ? `${contact.name}: ` : ''}${problem instanceof Error ? problem.message : 'Gagal menyimpan saldo awal.'}`)
    } finally { setBusy(false) }
  }

  const byCode = (code: string) => rows.find((account) => account.code.toLowerCase() === code.trim().toLowerCase())
  const amountOf = (text: string) => text.trim() ? parseNumber(text, { decimals }) : { ok: true as const, value: null }

  async function previewPaste(records: ImportRecord[]): Promise<ImportIssue[]> {
    return records.flatMap((record, row) => {
      const issues: ImportIssue[] = []
      if (!byCode(record.code!)) issues.push({ row, field: 'code', message: `Akun ${record.code} tidak ada di layar ini.` })
      for (const side of ['debit', 'credit'] as const) {
        const parsed = amountOf(record[side] ?? '')
        if (!parsed.ok) issues.push({ row, field: side, message: parsed.error })
        else if (parsed.value !== null && parsed.value < 0) issues.push({ row, field: side, message: 'Tidak boleh negatif.' })
      }
      return issues
    })
  }

  async function commitPaste(records: ImportRecord[]) {
    const next = new Map(amounts)
    for (const record of records) {
      const account = byCode(record.code!)!
      const debitValue = amountOf(record.debit ?? '')
      const creditValue = amountOf(record.credit ?? '')
      const net = (debitValue.ok ? debitValue.value ?? 0 : 0) - (creditValue.ok ? creditValue.value ?? 0 : 0)
      next.set(account.id, { debit: net > 0 ? net : null, credit: net < 0 ? -net : null })
    }
    setAmounts(next)
    return `${records.length} saldo diisi. Periksa, lalu simpan.`
  }

  return <FormPage title="Saldo awal" dirty={dirty} busy={busy} onAction={() => void save()}
    description={`Saldo setiap akun per ${formatDate(opening.date)} (tanggal mulai pembukuan). Selisih debit dan kredit masuk ke ${equity?.name ?? 'Ekuitas Saldo Awal'}.`}
    actions={[{ id: 'save', label: 'Simpan saldo awal', primary: true }]}
    footer={<span className="tabular-nums">Debit {format(debit)} · Kredit {format(credit)}</span>}>
    {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
      <div><p className="text-xs text-muted-foreground">Total debit</p><p className="text-lg font-semibold tabular-nums">{format(debit)}</p></div>
      <div><p className="text-xs text-muted-foreground">Total kredit</p><p className="text-lg font-semibold tabular-nums">{format(credit)}</p></div>
      <div>
        <p className="text-xs text-muted-foreground">{equity ? `${equity.code} ${equity.name}` : 'Ekuitas Saldo Awal'}</p>
        <p className={cn('text-lg font-semibold tabular-nums', difference !== 0 && 'text-primary')}>{difference === 0 ? format(0) : `${format(Math.abs(difference))} ${difference > 0 ? 'kredit' : 'debit'}`}</p>
      </div>
    </div>

    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-0 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari kode atau nama" aria-label="Cari akun" className="pl-8" />
      </div>
      <div className="flex items-center gap-2">
        <Switch id="opening-filled" checked={filledOnly} onCheckedChange={setFilledOnly} />
        <Label htmlFor="opening-filled" className="font-normal">Hanya yang terisi</Label>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setPasting(true)}><ClipboardPaste />Tempel dari spreadsheet</Button>
    </div>

    <div className="rounded-lg border">
      <div className="hidden grid-cols-[8rem_1fr_10rem_10rem] gap-3 border-b px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
        <span>Kode</span><span>Akun</span><span className="text-right">Debit</span><span className="text-right">Kredit</span>
      </div>
      {sections.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Tidak ada akun yang cocok.</p>}
      {sections.map((section) => <Fragment key={section.root}>
        <div className="border-b bg-muted/50 px-3 py-2 text-sm font-semibold">{ROOT_LABELS[section.root]}</div>
        {section.rows.map((account) => {
          const value = amounts.get(account.id)
          return <div key={account.id} className={cn('grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b px-3 py-2 last:border-b-0 md:grid-cols-[8rem_1fr_10rem_10rem]', bad === `a:${account.id}` && 'bg-destructive/5 outline outline-1 -outline-offset-1 outline-destructive')}>
            <span className="col-span-2 text-sm md:col-span-1"><span className="font-mono text-xs text-muted-foreground">{account.code}</span><span className="md:hidden"> {account.name}</span></span>
            <span className="hidden text-sm md:block">{account.name}{!account.active && <span className="text-xs text-muted-foreground"> (nonaktif)</span>}</span>
            <NumberInput value={value?.debit ?? null} decimals={decimals} min={0} aria-label={`Debit ${account.name}`} inputClassName="text-right" placeholder={mobile ? 'Debit' : undefined}
              onChange={(next) => set(account.id, 'debit', next)} />
            <NumberInput value={value?.credit ?? null} decimals={decimals} min={0} aria-label={`Kredit ${account.name}`} inputClassName="text-right" placeholder={mobile ? 'Kredit' : undefined}
              onChange={(next) => set(account.id, 'credit', next)} />
          </div>
        })}
      </Fragment>)}
    </div>

    {SIDES.map((side) => {
      const account = accounts.find((a) => a.system_key === side.systemKey)
      if (!account) return null
      const sideRows = contactRows.filter((row) => row.kind === side.kind)
      const total = sideRows.reduce((sum, row) => sum + (side.kind === 'customer' ? (row.debit ?? 0) - (row.credit ?? 0) : (row.credit ?? 0) - (row.debit ?? 0)), 0)
      return <section key={side.kind} className="rounded-lg border" aria-label={side.title}>
        <div className="flex items-center justify-between gap-3 border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
          <span>{side.title} <span className="font-mono text-xs font-normal text-muted-foreground">{account.code}</span></span>
          <span className="tabular-nums">{format(total)}</span>
        </div>
        {sideRows.map((row) => <div key={row.contactId} className={cn('grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b px-3 py-2 md:grid-cols-[1fr_10rem_10rem_2rem]', bad === `c:${row.contactId}` && 'bg-destructive/5 outline outline-1 -outline-offset-1 outline-destructive')}>
          <span className="col-span-2 flex items-center justify-between gap-2 text-sm md:col-span-1">
            {row.name}
            <Button type="button" variant="ghost" size="icon" className="size-8 md:hidden" aria-label={`Hapus ${row.name}`} onClick={() => setContactRows(contactRows.filter((other) => other.contactId !== row.contactId))}><X /></Button>
          </span>
          <NumberInput value={row.debit} decimals={decimals} min={0} aria-label={`Debit ${row.name}`} inputClassName="text-right" placeholder={mobile ? 'Debit' : undefined} onChange={(next) => setContact(row.contactId, 'debit', next)} />
          <NumberInput value={row.credit} decimals={decimals} min={0} aria-label={`Kredit ${row.name}`} inputClassName="text-right" placeholder={mobile ? 'Kredit' : undefined} onChange={(next) => setContact(row.contactId, 'credit', next)} />
          <Button type="button" variant="ghost" size="icon" className="hidden size-8 justify-self-end md:inline-flex" aria-label={`Hapus ${row.name}`} onClick={() => setContactRows(contactRows.filter((other) => other.contactId !== row.contactId))}><X /></Button>
        </div>)}
        <div className="px-3 py-2">
          <Combobox value={null} placeholder={side.add} aria-label={side.add} className="max-w-sm" emptyText="Ketik nama untuk mencari."
            search={async (query) => (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q: query, kind: side.kind })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))}
            onChange={(option) => { if (option) void addContact(side.kind, account.id, { id: Number(option.value), kind: side.kind, label: option.label, description: '' }) }} />
        </div>
      </section>
    })}
    <section className="rounded-lg border" aria-label="Stok awal per barang">
      <div className="flex items-center justify-between gap-3 border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
        <span>Persediaan per barang</span>
        <span className="tabular-nums">{format(stockValue)}</span>
      </div>
      {stockRows.length > 0 && <div className="hidden grid-cols-[1fr_9rem_10rem_8rem_2rem] gap-3 border-b px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
        <span>Barang</span><span className="text-right">Jumlah</span><span className="text-right">Nilai</span><span className="text-right">Harga rata-rata</span><span />
      </div>}
      {stockRows.map((row) => <div key={row.itemId} className={cn('grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b px-3 py-2 md:grid-cols-[1fr_9rem_10rem_8rem_2rem]', bad === `s:${row.itemId}` && 'bg-destructive/5 outline outline-1 -outline-offset-1 outline-destructive')}>
        <span className="col-span-2 flex items-center justify-between gap-2 text-sm md:col-span-1">
          <span>{row.name}{row.unit && <span className="text-xs text-muted-foreground"> ({row.unit})</span>}</span>
          <Button type="button" variant="ghost" size="icon" className="size-8 md:hidden" aria-label={`Hapus ${row.name}`} onClick={() => setStockRows(stockRows.filter((other) => other.itemId !== row.itemId))}><X /></Button>
        </span>
        <NumberInput value={row.quantity} decimals={3} min={0} aria-label={`Jumlah ${row.name}`} inputClassName="text-right" placeholder={mobile ? 'Jumlah' : undefined} onChange={(next) => setStock(row.itemId, 'quantity', next)} />
        <NumberInput value={row.value} decimals={decimals} min={0} aria-label={`Nilai ${row.name}`} inputClassName="text-right" placeholder={mobile ? 'Nilai' : undefined} onChange={(next) => setStock(row.itemId, 'value', next)} />
        <span className="hidden text-right text-sm tabular-nums text-muted-foreground md:block">{row.quantity ? format(Math.round((row.value ?? 0) * 1000 / row.quantity)) : '–'}</span>
        <Button type="button" variant="ghost" size="icon" className="hidden size-8 justify-self-end md:inline-flex" aria-label={`Hapus ${row.name}`} onClick={() => setStockRows(stockRows.filter((other) => other.itemId !== row.itemId))}><X /></Button>
      </div>)}
      <div className="px-3 py-2">
        <Combobox value={null} placeholder="Tambah barang…" aria-label="Tambah barang persediaan" className="max-w-sm" emptyText="Ketik nama barang persediaan."
          search={async (query) => (await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q: query })}`)).items.filter((hit) => hit.kind === 'inventory').map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))}
          onChange={(option) => { if (option) addItem({ id: Number(option.value), label: option.label, description: '', kind: 'inventory', sellable: true, purchasable: true, sell_price: 0, cost_price: 0 }) }} />
      </div>
      <p className="border-t px-3 py-2 text-xs text-muted-foreground">Nilainya masuk ke akun persediaan tiap barang, dan harga rata-ratanya jadi dasar harga pokok penjualan.</p>
    </section>
    <p className="text-xs text-muted-foreground">Pelanggan dan pemasok yang belum ada bisa dibuat atau diimpor lengkap dengan saldo awalnya dari halaman Pelanggan dan Pemasok.</p>

    <PasteImport open={pasting} onOpenChange={setPasting} title="Tempel saldo awal" fields={PASTE_FIELDS}
      description="Tempel kode akun dengan debit dan kredit dari spreadsheet. Saldo akun yang ditempel menggantikan isian di layar."
      example={[['Kode', 'Debit', 'Kredit'], ['1-10001', '5.000.000', ''], ['2-10400', '', '1.500.000']]}
      preview={previewPaste} commit={commitPaste} />
  </FormPage>
}
