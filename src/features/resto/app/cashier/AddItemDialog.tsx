/** @jsxImportSource react */
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { MenuProduct, OutletModifier } from '../../contract'
import { rupiah } from '../format'

/** Quantity, modifiers, and a note for one product. Required modifiers are fixed on; defaults start checked. The server validates everything again. */
export default function AddItemDialog({ base, billId, product, modifiers, onClose }: { base: string; billId: number; product: MenuProduct; modifiers: OutletModifier[]; onClose: () => void }) {
  const options = product.modifiers.map((a) => ({ ...a, shared: modifiers.find((m) => m.modifierId === a.modifierId) })).filter((o) => o.shared)
  return <FormDialog title={product.name} description={`${rupiah(product.entry!.price)} per porsi. Harga pilihan tambahan dihitung per porsi.`} submit="Tambah ke pesanan" busyLabel="Menambah…" onClose={onClose}
    onSubmit={async (data) => {
      const modifierIds = options.filter((o) => o.required || data.has(`m-${o.modifierId}`)).map((o) => o.modifierId)
      await request(`${base}/bills/${billId}/items`, 'POST', { productId: product.productId, qty: Number(data.get('qty')), note: data.get('note'), modifierIds })
      toast.success(`${product.name} ditambahkan.`); onClose()
    }}>
    <div className="space-y-2"><Label htmlFor="ai-qty">Jumlah</Label><Input id="ai-qty" name="qty" type="number" inputMode="numeric" required min={1} max={1000} step={1} defaultValue={1} /></div>
    {options.length > 0 && <fieldset className="space-y-2"><legend className="text-sm font-medium">Pilihan tambahan</legend>
      {options.map((o) => {
        const m = o.shared!
        const usable = m.active && m.price !== null && m.available
        return <div key={o.modifierId} className="flex items-center gap-2">
          <Checkbox id={`ai-m-${o.modifierId}`} name={`m-${o.modifierId}`} defaultChecked={o.required || (o.isDefault && usable)} disabled={o.required || !usable} />
          <Label htmlFor={`ai-m-${o.modifierId}`}>{m.name}{m.price ? ` (+${rupiah(m.price)})` : ''}{o.required ? ' · wajib' : ''}{!usable ? ' · tidak tersedia' : ''}</Label>
        </div>
      })}
    </fieldset>}
    <div className="space-y-2"><Label htmlFor="ai-note">Catatan (opsional)</Label><Input id="ai-note" name="note" maxLength={200} autoComplete="off" /></div>
  </FormDialog>
}
