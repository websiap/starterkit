/** @jsxImportSource react */
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { MenuProduct, OutletModifier } from '../../contract'
import { rupiah } from '../format'
import type { LineInput } from './CashierScreen'

/**
 * "Pilihan tambahan" of one product before it joins the order: required choices first (always on), then the optional
 * ones with their defaults checked, a quantity, and a note. The server checks all of it again.
 */
export default function ChoiceDialog({ product, modifiers, onAdd, onClose }: { product: MenuProduct; modifiers: OutletModifier[]; onAdd: (line: LineInput) => Promise<void>; onClose: () => void }) {
  const options = product.modifiers.map((a) => ({ ...a, shared: modifiers.find((m) => m.modifierId === a.modifierId) })).filter((o) => o.shared)
    .sort((a, b) => Number(b.required) - Number(a.required))
  return <FormDialog title={product.name} description={`${rupiah(product.entry!.price)} per porsi.`} submit="Tambah" busyLabel="Menambah…" onClose={onClose}
    onSubmit={async (data) => {
      const modifierIds = options.filter((o) => o.required || data.has(`m-${o.modifierId}`)).map((o) => o.modifierId)
      await onAdd({ productId: product.productId, qty: Number(data.get('qty')), note: String(data.get('note') ?? '').trim(), modifierIds })
    }}>
    {options.length > 0 && <fieldset className="space-y-2"><legend className="text-sm font-medium">Pilihan tambahan</legend>
      {options.map((o) => {
        const m = o.shared!
        const usable = m.active && m.price !== null && m.available
        return <div key={o.modifierId} className="flex items-center gap-2">
          <Checkbox id={`cd-m-${o.modifierId}`} name={`m-${o.modifierId}`} defaultChecked={o.required || (o.isDefault && usable)} disabled={o.required || !usable} />
          <Label htmlFor={`cd-m-${o.modifierId}`}>{m.name}{m.price ? ` (+${rupiah(m.price)})` : ''}{o.required ? ' · wajib' : ''}{!usable ? ' · habis' : ''}</Label>
        </div>
      })}
    </fieldset>}
    <div className="grid grid-cols-[6rem_1fr] gap-3">
      <div className="space-y-2"><Label htmlFor="cd-qty">Jumlah</Label><Input id="cd-qty" name="qty" type="number" inputMode="numeric" required min={1} max={1000} step={1} defaultValue={1} /></div>
      <div className="space-y-2"><Label htmlFor="cd-note">Catatan (opsional)</Label><Input id="cd-note" name="note" maxLength={200} autoComplete="off" autoFocus /></div>
    </div>
  </FormDialog>
}
