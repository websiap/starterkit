/** @jsxImportSource react */
import { allowed } from '../access-client'
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { PRODUCT_LIMITS, type Group, type Opts } from '@/features/shopkit/contract'
import { blankPrice, blankReseller, blankStock, blankWeight, setWholesale, type Draft, type DraftReseller } from '@/features/shopkit/product-form'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { NumberInput } from './NumberInput'

const SELECT = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
const ORDER_NOTE = 'Kondisi teratas yang pertama kali sesuai adalah yang akan digunakan.'

/** One select per group: an option or Apa Saja. Disabled (all Apa Saja) when the kind does not vary. */
function Conditions({ groups, opts, onChange, varies, label }: { groups: Group[]; opts: Opts; onChange: (opts: Opts) => void; varies: boolean; label: string }) {
  if (!groups.length) return null
  return <>{groups.map((group, g) => <div key={g} className="w-32 space-y-1">
    <Label className="text-xs text-muted-foreground" htmlFor={`${label}-g${g}`}>{group.name || `Grup ${g + 1}`}</Label>
    <select id={`${label}-g${g}`} className={SELECT} disabled={!varies} value={opts[g] ?? ''}
      onChange={(e) => onChange(opts.map((ref, i) => (i === g ? (e.target.value ? Number(e.target.value) : null) : ref)))}>
      <option value="">Apa Saja</option>
      {group.options.map((option) => <option key={option.ref} value={option.ref}>{option.name || '(tanpa nama)'}</option>)}
    </select>
  </div>)}</>
}

function Value({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="w-36 space-y-1"><Label className="text-xs text-muted-foreground" htmlFor={id}>{label}</Label>{children}</div>
}

/** The shared list: ordered rows with move and delete, and an add button. */
function RuleList<T>({ rules, onChange, blank, canAdd, title, description, error, extra, row, allowEmpty = false, empty }: {
  rules: T[]; onChange: (rules: T[]) => void; blank: () => T; canAdd: boolean; title: string; description: ReactNode; error?: string; extra?: ReactNode
  allowEmpty?: boolean; empty?: ReactNode
  row: (rule: T, update: (rule: T) => void, index: number) => ReactNode
}) {
  const move = (from: number, to: number) => { const next = [...rules]; const [r] = next.splice(from, 1); next.splice(to, 0, r!); onChange(next) }
  return <Card>
    <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      {extra}
      <ol className="space-y-2">
        {rules.map((rule, i) => <li key={i} className="flex flex-wrap items-end gap-3 rounded-md border p-3">
          <span className="mb-2 w-5 text-xs font-medium tabular-nums text-muted-foreground">{i + 1}.</span>
          {row(rule, (next) => onChange(rules.map((r, j) => (j === i ? next : r))), i)}
          <div className="ml-auto flex gap-1">
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Naikkan aturan ${i + 1}`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Turunkan aturan ${i + 1}`} disabled={i === rules.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus aturan ${i + 1}`} disabled={!allowEmpty && rules.length === 1} onClick={() => onChange(rules.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        </li>)}
      </ol>
      {rules.length === 0 && empty}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {canAdd && <Button type="button" variant="outline" disabled={rules.length >= PRODUCT_LIMITS.rules} onClick={() => onChange([...rules, blank()])}><Plus />Tambah aturan</Button>}
    </CardContent>
  </Card>
}

const anyOpts = (draft: Draft) => draft.groups.map(() => null)

export function PriceTab({ draft, setDraft, error }: { draft: Draft; setDraft: (draft: Draft) => void; error?: string }) {
  return <RuleList title="Harga" error={error} rules={draft.priceRules} onChange={(priceRules) => setDraft({ ...draft, priceRules })}
    blank={() => blankPrice(anyOpts(draft), draft.wholesale ? 2 : 1)} canAdd={draft.varyPrice || draft.wholesale}
    description={<>{ORDER_NOTE} {draft.wholesale && 'Untuk harga grosir, jumlah minimal tertinggi yang tercapai yang dipakai.'}{!draft.varyPrice && draft.groups.length > 0 && ' Nyalakan “Harga bervariasi” di tab Variasi untuk membedakan harga per opsi.'}</>}
    extra={<label className="flex items-center gap-2 text-sm"><Checkbox checked={draft.wholesale} onCheckedChange={(on) => setDraft(setWholesale(draft, on === true))} />Memiliki harga grosir</label>}
    row={(rule, update, i) => <>
      <Conditions groups={draft.groups} opts={rule.opts} varies={draft.varyPrice} label={`price-${i}`} onChange={(opts) => update({ ...rule, opts })} />
      {draft.wholesale && <Value id={`price-${i}-min`} label="Jumlah minimal"><NumberInput id={`price-${i}-min`} value={rule.minQty} onChange={(minQty) => update({ ...rule, minQty })} /></Value>}
      <Value id={`price-${i}-price`} label="Harga (Rp)"><NumberInput id={`price-${i}-price`} value={rule.price} onChange={(price) => update({ ...rule, price })} /></Value>
      <Value id={`price-${i}-compare`} label="Harga coret (Rp)"><NumberInput id={`price-${i}-compare`} value={rule.compareAt} onChange={(compareAt) => update({ ...rule, compareAt })} /></Value>
      {allowed('product.cost') && <Value id={`price-${i}-cost`} label="Harga modal (Rp)"><NumberInput id={`price-${i}-cost`} value={rule.cost} onChange={(cost) => update({ ...rule, cost })} /></Value>}
    </>} />
}

export function StockTab({ draft, setDraft, error }: { draft: Draft; setDraft: (draft: Draft) => void; error?: string }) {
  return <RuleList title="Stok" error={error} rules={draft.stockRules} onChange={(stockRules) => setDraft({ ...draft, stockRules })}
    blank={() => blankStock(anyOpts(draft))} canAdd={draft.varyStock}
    description={<>{ORDER_NOTE} Aturan dengan “Apa Saja” memakai satu stok bersama untuk semua kombinasi yang cocok.</>}
    extra={<div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <label className="flex items-center gap-2"><Checkbox checked={draft.trackStock} onCheckedChange={(on) => setDraft({ ...draft, trackStock: on === true })} />Lacak stok</label>
      <label className="flex items-center gap-2"><Checkbox checked={draft.allowBackorder} disabled={!draft.trackStock} onCheckedChange={(on) => setDraft({ ...draft, allowBackorder: on === true })} />Tetap bisa dibeli walau stok habis</label>
    </div>}
    row={(rule, update, i) => <>
      <Conditions groups={draft.groups} opts={rule.opts} varies={draft.varyStock} label={`stock-${i}`} onChange={(opts) => update({ ...rule, opts })} />
      <Value id={`stock-${i}-sku`} label="Kode stok (SKU)"><Input id={`stock-${i}-sku`} maxLength={PRODUCT_LIMITS.sku} value={rule.sku} onChange={(e) => update({ ...rule, sku: e.target.value })} /></Value>
      <Value id={`stock-${i}-stock`} label="Stok"><NumberInput id={`stock-${i}-stock`} negative disabled={!draft.trackStock} value={rule.stock} onChange={(stock) => update({ ...rule, stock })} /></Value>
    </>} />
}

export function WeightTab({ draft, setDraft, error }: { draft: Draft; setDraft: (draft: Draft) => void; error?: string }) {
  return <RuleList title="Berat" error={error} rules={draft.weightRules} onChange={(weightRules) => setDraft({ ...draft, weightRules })}
    blank={() => blankWeight(anyOpts(draft))} canAdd={draft.varyWeight} description={<>{ORDER_NOTE} Berat dipakai untuk menghitung ongkos kirim.</>}
    row={(rule, update, i) => <>
      <Conditions groups={draft.groups} opts={rule.opts} varies={draft.varyWeight} label={`weight-${i}`} onChange={(opts) => update({ ...rule, opts })} />
      <Value id={`weight-${i}-grams`} label="Berat (gram)"><NumberInput id={`weight-${i}-grams`} value={rule.grams} onChange={(grams) => update({ ...rule, grams })} /></Value>
    </>} />
}

/** Reseller: per group, the same ordered price rules as Harga. A group without rules pays the normal price. */
export function ResellerTab({ draft, setDraft, groups, error }: { draft: Draft; setDraft: (draft: Draft) => void; groups: { id: number; name: string }[]; error?: string }) {
  const setGroup = (groupId: number, rules: DraftReseller[]) => {
    // Keep the groups' order stable: rules of other groups first as they were, this group's in their new order.
    setDraft({ ...draft, resellerRules: [...draft.resellerRules.filter((r) => r.groupId !== groupId), ...rules] })
  }
  return <div className="space-y-4">
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {groups.map((group) => <RuleList key={group.id} title={group.name} allowEmpty rules={draft.resellerRules.filter((r) => r.groupId === group.id)}
      onChange={(rules) => setGroup(group.id, rules)} blank={() => blankReseller(group.id, anyOpts(draft), 1)} canAdd
      description={<>Harga untuk anggota grup {group.name} yang sudah masuk ke akunnya. {ORDER_NOTE}</>}
      empty={<p className="text-sm text-muted-foreground">Belum ada harga reseller: anggota membayar harga normal.</p>}
      row={(rule, update, i) => <>
        <Conditions groups={draft.groups} opts={rule.opts} varies={draft.varyPrice} label={`reseller-${group.id}-${i}`} onChange={(opts) => update({ ...rule, opts })} />
        {draft.wholesale && <Value id={`reseller-${group.id}-${i}-min`} label="Jumlah minimal"><NumberInput id={`reseller-${group.id}-${i}-min`} value={rule.minQty} onChange={(minQty) => update({ ...rule, minQty })} /></Value>}
        <Value id={`reseller-${group.id}-${i}-price`} label="Harga (Rp)"><NumberInput id={`reseller-${group.id}-${i}-price`} value={rule.price} onChange={(price) => update({ ...rule, price })} /></Value>
      </>} />)}
  </div>
}
