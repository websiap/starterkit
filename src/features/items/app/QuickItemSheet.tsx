/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { Field, useMoney } from '@/features/ledger/app/ui'
import { ITEM_KINDS, SELECTABLE_KINDS, type Item, type ItemKind } from '../contract'
import { useItemLookups } from './item-lookups'

/**
 * Creates an item sold at a price from just a name, a kind, and the price, for a picker that found nothing
 * (`onCreate` of a Combobox). The usual sales account is used; the rest can be filled in later from the items page.
 */
export function QuickItemSheet({ open, initialName = '', onClose, onCreated }: { open: boolean; initialName?: string; onClose: () => void; onCreated: (item: Item) => void }) {
  const [name, setName] = useState(initialName)
  const [kind, setKind] = useState<ItemKind>('service')
  const [price, setPrice] = useState(0)
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const { defaultSell } = useItemLookups()
  const { decimals } = useMoney()
  useEffect(() => { if (open) { setName(initialName); setKind('service'); setPrice(0); setError(null) } }, [open, initialName])

  async function save() {
    setBusy(true); setError(null)
    try {
      const { item } = await request<{ item: Item }>('/api/items', 'POST', { kind, name, sellable: true, purchasable: false, sellPrice: price, sellAccountId: defaultSell?.id ?? null })
      toast.success(`${item.name} dibuat.`)
      onCreated(item)
      onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal menyimpan barang.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  const general = error && !['name', 'sellPrice'].includes(error.field ?? '') ? error.message : null
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={name !== initialName || price !== 0 || kind !== 'service'} busy={busy} onSubmit={() => void save()}
    title="Barang atau jasa baru" description="Cukup nama, jenis, dan harga jual. Lengkapi sisanya nanti dari halaman Barang & jasa.">
    {general && <Alert variant="destructive"><AlertCircle /><AlertDescription>{general}</AlertDescription></Alert>}
    <Field id="quick-item-name" label="Nama" error={on('name')}>
      <Input id="quick-item-name" autoFocus value={name} maxLength={120} aria-invalid={!!on('name')} onChange={(event) => setName(event.target.value)} />
    </Field>
    <Field id="quick-item-kind" label="Jenis">
      <Select value={kind} onValueChange={(next) => setKind(next as ItemKind)}>
        <SelectTrigger id="quick-item-kind" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{SELECTABLE_KINDS.map((option) => <SelectItem key={option} value={option}>{ITEM_KINDS[option].label}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
    <Field id="quick-item-price" label="Harga jual" error={on('sellPrice')}>
      <NumberInput id="quick-item-price" value={price} decimals={decimals} min={0} aria-invalid={!!on('sellPrice')} onChange={(value) => setPrice(value ?? 0)} />
    </Field>
  </FormSheet>
}
