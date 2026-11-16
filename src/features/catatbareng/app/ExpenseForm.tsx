/** @jsxImportSource react */
import { useId, type FormEvent } from 'react'
import type { Category } from '@/features/catatbareng/contract'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { money, type Draft } from './form'

const selectClass = 'min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-ring'

export function CategorySelect({ categories, value, onChange, id, required = false }: { categories: Category[]; value: string; onChange: (value: string) => void; id: string; required?: boolean }) {
  return <select data-slot="category-select" id={id} className={selectClass} value={value} onChange={(event) => onChange(event.target.value)} required={required}>
    <option value="">{required ? 'Pilih kategori' : 'Tanpa kategori'}</option>
    {categories.filter((category) => !category.archived || String(category.id) === value).map((category) => <option key={category.id} value={category.id}>{category.name}{category.archived ? ' (diarsipkan)' : ''}</option>)}
  </select>
}

export default function ExpenseForm({ draft, setDraft, categories, busy, submit, label, disabled = false }: { draft: Draft; setDraft: (draft: Draft) => void; categories: Category[]; busy: boolean; submit: (event: FormEvent) => void; label: string; disabled?: boolean }) {
  const id = useId()
  const sum = draft.splits.reduce((total, split) => total + BigInt(/^\d+$/.test(split.amount) ? split.amount : '0'), 0n)
  return <form data-slot="expense-form" onSubmit={submit}><fieldset data-slot="expense-fields" disabled={busy || disabled} className="flex flex-col gap-5">
    <div data-slot="expense-amount-date" className="grid gap-4 sm:grid-cols-2">
      <div data-slot="expense-field" className="flex flex-col gap-2"><Label htmlFor={`${id}-amount`}>Nominal (Rp)</Label><Input id={`${id}-amount`} className="h-12 text-xl font-semibold tabular-nums" inputMode="numeric" pattern="[0-9]+" required maxLength={16} placeholder="0" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /></div>
      <div data-slot="expense-field" className="flex flex-col gap-2"><Label htmlFor={`${id}-date`}>Tanggal pengeluaran</Label><Input id={`${id}-date`} type="date" required value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} className="h-12" /></div>
    </div>
    <div data-slot="expense-field" className="flex flex-col gap-2"><Label htmlFor={`${id}-note`}>Catatan <span className="font-normal text-muted-foreground">(opsional)</span></Label><Input className="min-h-11" id={`${id}-note`} maxLength={2000} placeholder="Contoh: belanja mingguan" value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></div>
    <label data-slot="split-toggle" className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={draft.split} onChange={(event) => setDraft({ ...draft, split: event.target.checked, splits: draft.splits.length >= 2 ? draft.splits : [{ categoryId: draft.categoryId, amount: draft.amount }, { categoryId: '', amount: '' }] })} />Bagi nominal ke beberapa kategori</label>
    {draft.split ? <div data-slot="expense-splits" className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">Minimal dua kategori berbeda. Total pembagian harus sama persis dengan nominal.</p>
      {draft.splits.map((split, index) => <div data-slot="expense-split" key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
        <div data-slot="split-field" className="flex flex-col gap-1"><Label htmlFor={`${id}-category-${index}`}>Kategori {index + 1}</Label><CategorySelect id={`${id}-category-${index}`} required categories={categories} value={split.categoryId} onChange={(categoryId) => setDraft({ ...draft, splits: draft.splits.map((item, i) => i === index ? { ...item, categoryId } : item) })} /></div>
        <div data-slot="split-field" className="flex flex-col gap-1"><Label htmlFor={`${id}-split-${index}`}>Nominal (Rp)</Label><Input id={`${id}-split-${index}`} className="min-h-11" inputMode="numeric" pattern="[0-9]+" maxLength={16} required value={split.amount} onChange={(event) => setDraft({ ...draft, splits: draft.splits.map((item, i) => i === index ? { ...item, amount: event.target.value } : item) })} /></div>
        <Button className="min-h-11 min-w-11" type="button" variant="ghost" size="icon-lg" aria-label={`Hapus pembagian ${index + 1}`} disabled={draft.splits.length <= 2} onClick={() => setDraft({ ...draft, splits: draft.splits.filter((_, i) => i !== index) })}>×</Button>
      </div>)}
      <div className="flex flex-wrap items-center justify-between gap-2"><Button className="min-h-11" type="button" variant="outline" size="sm" disabled={draft.splits.length >= 100} onClick={() => setDraft({ ...draft, splits: [...draft.splits, { categoryId: '', amount: '' }] })}>Tambah pembagian</Button><p className="text-sm tabular-nums" aria-live="polite">Terbagi {money(sum.toString())}</p></div>
      <Button className="min-h-11 self-start" type="button" size="sm" variant="ghost" onClick={() => setDraft({ ...draft, split: false, categoryId: '' })}>Hapus pembagian, gunakan satu kategori</Button>
    </div> : <div data-slot="expense-field" className="flex flex-col gap-2"><Label htmlFor={`${id}-category`}>Kategori</Label><CategorySelect id={`${id}-category`} categories={categories} value={draft.categoryId} onChange={(categoryId) => setDraft({ ...draft, categoryId })} /></div>}
    <Button type="submit" size="lg" className="min-h-11 w-full sm:w-auto sm:self-start">{busy ? 'Menyimpan…' : label}</Button>
  </fieldset></form>
}
