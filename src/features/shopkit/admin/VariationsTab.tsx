/** @jsxImportSource react */
import { Plus, Trash2, X } from 'lucide-react'
import { PRODUCT_LIMITS } from '@/features/shopkit/contract'
import { addGroup, addOption, removeGroup, removeOption, setVary, type Draft, type RuleKind } from '@/features/shopkit/product-form'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'

const VARY: { kind: RuleKind; key: 'varyPrice' | 'varyStock' | 'varyWeight'; label: string }[] = [
  { kind: 'price', key: 'varyPrice', label: 'Harga bervariasi' },
  { kind: 'stock', key: 'varyStock', label: 'Stok bervariasi' },
  { kind: 'weight', key: 'varyWeight', label: 'Berat bervariasi' },
]

/** Variasi: up to three groups with their options, and which values differ per variation. */
export function VariationsTab({ draft, setDraft, error }: { draft: Draft; setDraft: (draft: Draft) => void; error?: string }) {
  const rename = (g: number, name: string) => setDraft({ ...draft, groups: draft.groups.map((group, i) => (i === g ? { ...group, name } : group)) })
  const renameOption = (g: number, ref: number, name: string) => setDraft({
    ...draft, groups: draft.groups.map((group, i) => (i !== g ? group : { ...group, options: group.options.map((o) => (o.ref === ref ? { ...o, name } : o)) })),
  })

  return <div className="space-y-4">
    <Card>
      <CardHeader><CardTitle>Grup variasi</CardTitle><CardDescription>Misalnya Ukuran (S, M, L) dan Warna (Hitam, Putih). Maks. {PRODUCT_LIMITS.groups} grup.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {draft.groups.length === 0 && <p className="text-sm text-muted-foreground">Produk ini belum punya variasi.</p>}
        {draft.groups.map((group, g) => <fieldset key={g} className="space-y-3 rounded-md border p-3">
          <div className="flex items-center gap-2">
            <Input aria-label={`Nama grup ${g + 1}`} placeholder="Nama grup, mis. Ukuran" maxLength={PRODUCT_LIMITS.groupName} value={group.name} onChange={(e) => rename(g, e.target.value)} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Hapus grup ${group.name || g + 1}`} onClick={() => setDraft(removeGroup(draft, g))}><Trash2 /></Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {group.options.map((option) => <div key={option.ref} className="flex items-center rounded-md border bg-muted/40 pr-1">
              <Input aria-label={`Opsi di ${group.name || `grup ${g + 1}`}`} placeholder="Opsi" className="h-8 w-32 border-0 bg-transparent shadow-none" maxLength={PRODUCT_LIMITS.optionName}
                value={option.name} onChange={(e) => renameOption(g, option.ref, e.target.value)} />
              <Button type="button" variant="ghost" size="icon" className="size-6" aria-label={`Hapus opsi ${option.name}`} disabled={group.options.length === 1}
                onClick={() => setDraft(removeOption(draft, g, option.ref))}><X className="size-3.5" /></Button>
            </div>)}
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={group.options.length >= PRODUCT_LIMITS.options} onClick={() => setDraft(addOption(draft, g))}><Plus />Opsi</Button>
          </div>
        </fieldset>)}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="button" variant="outline" disabled={draft.groups.length >= PRODUCT_LIMITS.groups} onClick={() => setDraft(addGroup(draft, ''))}><Plus />Tambah grup variasi</Button>
      </CardContent>
    </Card>

    {(draft.groups.length > 0 || draft.varyPrice || draft.varyStock || draft.varyWeight) && <Card>
      <CardHeader><CardTitle>Yang berbeda per variasi</CardTitle><CardDescription>Nyalakan, lalu atur aturannya di tab Harga, Stok, atau Berat.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {VARY.map((item) => <label key={item.kind} className="flex items-center gap-2 text-sm">
          <Checkbox checked={draft[item.key]} onCheckedChange={(on) => setDraft(setVary(draft, item.kind, on === true))} />{item.label}
        </label>)}
        <p className="text-xs text-muted-foreground">Mematikan pilihan ini menyisakan satu aturan “Apa Saja”, diambil dari aturan teratas.</p>
      </CardContent>
    </Card>}
  </div>
}
