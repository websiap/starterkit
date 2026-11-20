/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import type { Account } from '@/features/ledger/contract'
import { Field, useMoney } from '@/features/ledger/app/ui'
import { ITEM_KINDS, SELECTABLE_KINDS, type Item, type ItemInput, type ItemKind } from '../contract'
import { useItemLookups } from './item-lookups'

type Errors = Partial<Record<keyof ItemInput | 'form', string>>

/** What the sheet edits: an item, or a new one (optionally with a name already typed). */
export type ItemTarget = { item: Item } | { name?: string }

const NONE = '__none'
const accountOption = (account: Pick<Account, 'id' | 'code' | 'name'>): ComboboxOption => ({ value: String(account.id), label: account.name, hint: account.code })

const emptyForm = (target: ItemTarget): ItemInput => {
  if ('item' in target) {
    const i = target.item
    return { kind: i.kind, code: i.code ?? '', name: i.name, categoryId: i.category_id, unitId: i.unit_id, sellable: i.sellable, purchasable: i.purchasable, sellPrice: i.sell_price,
      sellAccountId: i.sell_account_id, sellTaxId: i.sell_tax_id, sellDescription: i.sell_description, costPrice: i.cost_price, costAccountId: i.cost_account_id, purchaseTaxId: i.purchase_tax_id, purchaseDescription: i.purchase_description,
      inventoryAccountId: i.inventory_account_id, cogsAccountId: i.cogs_account_id, reorderPoint: i.reorder_point }
  }
  return { kind: 'service', code: '', name: target.name ?? '', categoryId: null, unitId: null, sellable: true, purchasable: false, sellPrice: 0, sellAccountId: null, sellTaxId: null,
    sellDescription: '', costPrice: 0, costAccountId: null, purchaseTaxId: null, purchaseDescription: '', inventoryAccountId: null, cogsAccountId: null, reorderPoint: 0 }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-4">
    <h3 className="border-b pb-1 text-sm font-semibold">{title}</h3>
    {children}
  </section>
}

/** The item form in a sheet: Umum, then Penjualan and Pembelian, each switched on by its checkbox. `onSaved` gets the saved item. */
export function ItemSheet({ target, onClose, onSaved }: { target: ItemTarget | null; onClose: () => void; onSaved?: (item: Item) => void }) {
  const editing = target && 'item' in target ? target.item : null
  const [form, setForm] = useState<ItemInput>(() => emptyForm(target ?? {}))
  const [initial, setInitial] = useState(form)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const lookups = useItemLookups()
  const { decimals } = useMoney()
  const { defaultSell, defaultCost, defaultStock, defaultCogs } = lookups

  useEffect(() => {
    if (!target) return
    const next = emptyForm(target)
    setForm(next); setInitial(next); setErrors({})
    // Only when another record is opened: a refetch must not reset what is being typed.
  }, [target])

  // A new item gets the usual accounts as soon as the chart has loaded.
  useEffect(() => {
    if (editing || !target) return
    const fill = (current: ItemInput): ItemInput => ({ ...current, sellAccountId: current.sellAccountId ?? defaultSell?.id ?? null, costAccountId: current.costAccountId ?? defaultCost?.id ?? null,
      inventoryAccountId: current.inventoryAccountId ?? defaultStock?.id ?? null, cogsAccountId: current.cogsAccountId ?? defaultCogs?.id ?? null })
    setForm(fill)
    setInitial(fill)
  }, [target, editing, defaultSell?.id, defaultCost?.id, defaultStock?.id, defaultCogs?.id])

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const locked = editing !== null && editing.used > 0
  const stocked = form.kind === 'inventory'

  function edit(changes: Partial<ItemInput>) {
    setForm({ ...form, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  const search = (accounts: Account[]) => async (query: string): Promise<ComboboxOption[]> => {
    const words = query.trim().toLowerCase()
    return accounts.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 50).map(accountOption)
  }
  const picked = (id: number | null) => {
    const account = lookups.income.concat(lookups.cost, lookups.stock, lookups.cogs).find((a) => a.id === id) ?? null
    return account ? accountOption(account) : id !== null ? { value: String(id), label: `#${id}` } : null
  }
  const taxSelect = (id: string, side: 'output' | 'input', value: number | null, onChange: (value: number | null) => void, invalid?: string) =>
    <Select value={value === null ? NONE : String(value)} onValueChange={(next) => onChange(next === NONE ? null : Number(next))}>
      <SelectTrigger id={id} className="w-full" aria-invalid={!!invalid}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Tanpa pajak</SelectItem>
        {lookups.taxes.filter((tax) => (tax.active || tax.id === value) && (tax.kind === 'both' || tax.kind === side)).map((tax) => <SelectItem key={tax.id} value={String(tax.id)}>{tax.name}</SelectItem>)}
      </SelectContent>
    </Select>

  async function save() {
    setBusy(true); setErrors({})
    try {
      const result = editing
        ? await request<{ item: Item }>(`/api/items/${editing.id}`, 'PUT', { ...form, version: editing.version })
        : await request<{ item: Item }>('/api/items', 'POST', form)
      toast.success(editing ? 'Barang disimpan.' : `${result.item.name} dibuat.`)
      onSaved?.(result.item)
      onClose()
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof ItemInput }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan barang.' })
    } finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void save()} wide
    title={editing ? 'Ubah barang atau jasa' : 'Barang atau jasa baru'} description={editing ? editing.name : 'Apa yang Anda jual atau beli.'}>
    {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}

    <Section title="Umum">
      <Field id="item-name" label="Nama" error={errors.name}>
        <Input id="item-name" autoFocus={!editing} value={form.name} maxLength={120} aria-invalid={!!errors.name} onChange={(event) => edit({ name: event.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="item-kind" label="Jenis" error={errors.kind} hint={ITEM_KINDS[form.kind].hint}>
          <Select value={form.kind} onValueChange={(kind) => edit({ kind: kind as ItemKind })}>
            <SelectTrigger id="item-kind" className="w-full" aria-invalid={!!errors.kind}><SelectValue /></SelectTrigger>
            <SelectContent>
              {SELECTABLE_KINDS.map((kind) => <SelectItem key={kind} value={kind} disabled={locked && editing!.kind !== kind && (kind === 'inventory' || editing!.kind === 'inventory')}>{ITEM_KINDS[kind].label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field id="item-code" label="Kode (opsional)" error={errors.code}>
          <Input id="item-code" value={form.code} maxLength={30} className="font-mono" aria-invalid={!!errors.code} onChange={(event) => edit({ code: event.target.value })} />
        </Field>
        <Field id="item-category" label="Kategori" error={errors.categoryId}>
          <Select value={form.categoryId === null ? NONE : String(form.categoryId)} onValueChange={(value) => edit({ categoryId: value === NONE ? null : Number(value) })}>
            <SelectTrigger id="item-category" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Tanpa kategori</SelectItem>
              {lookups.categories.filter((category) => category.active || category.id === form.categoryId).map((category) => <SelectItem key={category.id} value={String(category.id)}>{category.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field id="item-unit" label="Satuan" error={errors.unitId}>
          <Select value={form.unitId === null ? NONE : String(form.unitId)} onValueChange={(value) => edit({ unitId: value === NONE ? null : Number(value) })}>
            <SelectTrigger id="item-unit" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Tanpa satuan</SelectItem>
              {lookups.units.map((unit) => <SelectItem key={unit.id} value={String(unit.id)}>{unit.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {errors.sellable && <p className="text-xs text-destructive">{errors.sellable}</p>}
    </Section>

    <Section title="Penjualan">
      <div className="flex items-center gap-2">
        <Checkbox id="item-sellable" checked={form.sellable} onCheckedChange={(checked) => edit({ sellable: checked === true, ...(checked === true && form.sellAccountId === null ? { sellAccountId: defaultSell?.id ?? null } : {}) })} />
        <Label htmlFor="item-sellable" className="font-normal">Barang ini dijual</Label>
      </div>
      {form.sellable && <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="item-sell-price" label="Harga jual" error={errors.sellPrice}>
            <NumberInput id="item-sell-price" value={form.sellPrice} decimals={decimals} min={0} aria-invalid={!!errors.sellPrice} onChange={(value) => edit({ sellPrice: value ?? 0 })} />
          </Field>
          <Field id="item-sell-tax" label="Pajak penjualan" error={errors.sellTaxId}>{taxSelect('item-sell-tax', 'output', form.sellTaxId, (value) => edit({ sellTaxId: value }), errors.sellTaxId)}</Field>
        </div>
        <Field id="item-sell-account" label="Akun penjualan" error={errors.sellAccountId} hint="Akun pendapatan yang dikredit saat barang ini dijual.">
          <Combobox id="item-sell-account" value={picked(form.sellAccountId)} invalid={!!errors.sellAccountId} placeholder="Pilih akun" search={search(lookups.income)}
            onChange={(option) => edit({ sellAccountId: option ? Number(option.value) : null })} />
        </Field>
        <Field id="item-sell-description" label="Deskripsi di faktur (opsional)" error={errors.sellDescription}>
          <Textarea id="item-sell-description" rows={2} maxLength={1000} value={form.sellDescription} onChange={(event) => edit({ sellDescription: event.target.value })} />
        </Field>
      </>}
    </Section>

    <Section title="Pembelian">
      <div className="flex items-center gap-2">
        <Checkbox id="item-purchasable" checked={form.purchasable} onCheckedChange={(checked) => edit({ purchasable: checked === true, ...(checked === true && form.costAccountId === null ? { costAccountId: defaultCost?.id ?? null } : {}) })} />
        <Label htmlFor="item-purchasable" className="font-normal">Barang ini dibeli</Label>
      </div>
      {form.purchasable && <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="item-cost-price" label="Harga beli" error={errors.costPrice}>
            <NumberInput id="item-cost-price" value={form.costPrice} decimals={decimals} min={0} aria-invalid={!!errors.costPrice} onChange={(value) => edit({ costPrice: value ?? 0 })} />
          </Field>
          <Field id="item-purchase-tax" label="Pajak pembelian" error={errors.purchaseTaxId}>{taxSelect('item-purchase-tax', 'input', form.purchaseTaxId, (value) => edit({ purchaseTaxId: value }), errors.purchaseTaxId)}</Field>
        </div>
        {!stocked && <Field id="item-cost-account" label="Akun pembelian" error={errors.costAccountId} hint="Akun beban atau aset yang didebit saat barang ini dibeli.">
          <Combobox id="item-cost-account" value={picked(form.costAccountId)} invalid={!!errors.costAccountId} placeholder="Pilih akun" search={search(lookups.cost)}
            onChange={(option) => edit({ costAccountId: option ? Number(option.value) : null })} />
        </Field>}
        <Field id="item-purchase-description" label="Deskripsi di tagihan (opsional)" error={errors.purchaseDescription}>
          <Textarea id="item-purchase-description" rows={2} maxLength={1000} value={form.purchaseDescription} onChange={(event) => edit({ purchaseDescription: event.target.value })} />
        </Field>
      </>}
    </Section>

    {stocked && <Section title="Persediaan">
      <Field id="item-inventory-account" label="Akun persediaan" error={errors.inventoryAccountId}
        hint={editing?.has_movements ? 'Barang ini sudah punya stok, jadi akunnya tidak bisa diubah.' : 'Akun aset yang menampung nilai stok barang ini. Pembelian mendebitnya.'}>
        <Combobox id="item-inventory-account" value={picked(form.inventoryAccountId)} invalid={!!errors.inventoryAccountId} placeholder="Pilih akun" disabled={editing?.has_movements} search={search(lookups.stock)}
          onChange={(option) => edit({ inventoryAccountId: option ? Number(option.value) : null })} />
      </Field>
      <Field id="item-cogs-account" label="Akun harga pokok" error={errors.cogsAccountId} hint="Akun beban yang didebit saat barang ini terjual, sebesar harga pokok rata-ratanya.">
        <Combobox id="item-cogs-account" value={picked(form.cogsAccountId)} invalid={!!errors.cogsAccountId} placeholder="Pilih akun" search={search(lookups.cogs)}
          onChange={(option) => edit({ cogsAccountId: option ? Number(option.value) : null })} />
      </Field>
      <Field id="item-reorder-point" label="Batas stok menipis" error={errors.reorderPoint} hint="Barang muncul di daftar stok menipis bila jumlahnya sampai di batas ini. 0 berarti tidak dipantau.">
        <NumberInput id="item-reorder-point" value={form.reorderPoint} decimals={3} trimZeros min={0} aria-invalid={!!errors.reorderPoint} onChange={(value) => edit({ reorderPoint: value ?? 0 })} />
      </Field>
    </Section>}
  </FormSheet>
}
