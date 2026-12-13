/** @jsxImportSource react */
// Order > Label (`/admin/order/labels`): Order Custom Labels. Also the pieces other pages use: the coloured badge, the
// order's status pickers, and the list/report filter.
import { allowed } from '../access-client'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pencil, Plus, Tags, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { LABEL_COLOR_NAMES, LABEL_COLORS, LABEL_LIMITS, type LabelColor, type LabelSet, type LabelSetInput, type OrderLabel } from '@/features/shopkit/label'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { ORDER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/order-labels'
const COLOR_CLASSES: Record<LabelColor, string> = {
  gray: 'bg-zinc-100 text-zinc-700 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-200',
  red: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-950 dark:text-red-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-950 dark:text-orange-200',
  yellow: 'bg-yellow-50 text-yellow-800 ring-yellow-300 dark:bg-yellow-950 dark:text-yellow-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200',
  teal: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-950 dark:text-teal-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950 dark:text-blue-200',
  purple: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950 dark:text-violet-200',
  pink: 'bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-950 dark:text-pink-200',
}
const DOT: Record<LabelColor, string> = {
  gray: 'bg-zinc-400', red: 'bg-red-500', orange: 'bg-orange-500', yellow: 'bg-yellow-400', green: 'bg-emerald-500',
  teal: 'bg-teal-500', blue: 'bg-blue-500', purple: 'bg-violet-500', pink: 'bg-pink-500',
}

export const useLabelSets = () => useQuery<LabelSet[]>({ queryKey: [API], staleTime: 60_000 })

export function LabelBadge({ name, color, className }: { name: string; color: LabelColor; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', COLOR_CLASSES[color], className)}>{name}</span>
}

/** The order list's badges: one per set that gives the order a status. */
export function OrderLabelBadges({ ids }: { ids: number[] }) {
  const { data: sets = [] } = useLabelSets()
  const statuses = sets.flatMap((set) => set.statuses.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, set: set.name })))
  return <>{statuses.map((s) => <span key={s.id} title={`${s.set}: ${s.name}`}><LabelBadge name={s.name} color={s.color} /></span>)}</>
}

/** One select over every set's statuses, for the order list and Laporan Penjualan. Hidden while no set exists. */
export function LabelFilter({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  const { data: sets = [] } = useLabelSets()
  if (!sets.length) return null
  return <select aria-label="Label" className={cn('h-8 rounded-md border border-input bg-background px-2 text-sm', className)} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Semua label</option>
    {sets.map((set) => <optgroup key={set.id} label={set.name}>{set.statuses.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}</optgroup>)}
  </select>
}

/** Order detail: a select per set; a change saves at once and lands in Riwayat. */
export function OrderLabelPicker({ number, labels }: { number: string; labels: OrderLabel[] }) {
  const { data: sets = [] } = useLabelSets()
  const [busy, setBusy] = useState(false)
  if (!sets.length) return null
  async function choose(statusId: number) {
    setBusy(true)
    try { await request(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/label`, 'POST', { statusId }); toast.success('Label diubah.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah label.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-2">{sets.map((set) => {
    const current = labels.find((l) => l.setId === set.id)?.statusId ?? null
    const status = set.statuses.find((s) => s.id === current)
    return <label key={set.id} className="flex items-center gap-2">
      <span className="w-24 shrink-0 truncate text-muted-foreground">{set.name}</span>
      <span className={cn('size-2.5 shrink-0 rounded-full', status ? DOT[status.color] : 'border')} aria-hidden />
      <select className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm" disabled={busy || !allowed('order.edit')} value={current ?? ''}
        onChange={(e) => void choose(Number(e.target.value))}>
        {current === null && <option value="">Belum ada</option>}
        {set.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  })}</div>
}

type Draft = { name: string; statuses: { id: number | null; name: string; color: LabelColor }[]; defaultIndex: number | null }
const emptyDraft = (): Draft => ({ name: '', statuses: [{ id: null, name: '', color: 'gray' }], defaultIndex: 0 })
const draftOf = (set: LabelSet): Draft => ({
  name: set.name, statuses: set.statuses.map(({ id, name, color }) => ({ id, name, color })),
  defaultIndex: set.statuses.findIndex((s) => s.isDefault) === -1 ? null : set.statuses.findIndex((s) => s.isDefault),
})

export default function OrderLabelsPage() {
  const { data: sets, error } = useLabelSets()
  const [editing, setEditing] = useState<{ id: number | null; draft: Draft } | null>(null)
  const [removing, setRemoving] = useState<LabelSet | null>(null)
  const queryClient = useQueryClient()

  return <div className="space-y-6">
    <PageHeader title="Label Order" description="Tandai order dengan status buatan sendiri, misalnya tahap produksi atau prioritas. Setiap order punya satu status per label."
      actions={<Button onClick={() => setEditing({ id: null, draft: emptyDraft() })}><Plus />Tambah Label</Button>} />
    <SectionNav links={ORDER_LINKS} label="Order" />
    {error ? <EmptyState title="Label tidak bisa dimuat" description={error.message} />
      : sets && !sets.length ? <EmptyState icon={Tags} title="Belum ada label" description="Contoh: label Produksi dengan status Antri, Dijahit, Selesai. Order baru mendapat status default." />
      : <div className="grid gap-4 md:grid-cols-2">{(sets ?? []).map((set) => <section key={set.id} className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">{set.name}</h2>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing({ id: set.id, draft: draftOf(set) })}><Pencil />Edit</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(set)} aria-label={`Hapus ${set.name}`}><Trash2 /></Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">{set.statuses.map((s) => <span key={s.id} className="inline-flex items-center gap-1">
          <LabelBadge name={s.name} color={s.color} />{s.isDefault && <span className="text-xs text-muted-foreground">(default)</span>}</span>)}</div>
      </section>)}</div>}

    <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null) }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        {editing && <LabelForm id={editing.id} initial={editing.draft} onDone={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: [API] }) }} />}
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus label “${removing?.name ?? ''}”?`} description="Status label ini hilang dari semua order. Order dan riwayatnya tetap ada."
      onConfirm={async () => {
        if (!removing) return
        await request(`${API}/${removing.id}`, 'DELETE')
        toast.success('Label dihapus.')
      }} />
  </div>
}

function LabelForm({ id, initial, onDone }: { id: number | null; initial: Draft; onDone: () => void }) {
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const setStatus = (i: number, patch: Partial<Draft['statuses'][number]>) => setDraft({ ...draft, statuses: draft.statuses.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  const move = (i: number, by: -1 | 1) => {
    const statuses = [...draft.statuses]
    ;[statuses[i], statuses[i + by]] = [statuses[i + by]!, statuses[i]!]
    const d = draft.defaultIndex
    setDraft({ ...draft, statuses, defaultIndex: d === i ? i + by : d === i + by ? i : d })
  }
  const remove = (i: number) => {
    const d = draft.defaultIndex
    setDraft({ ...draft, statuses: draft.statuses.filter((_, k) => k !== i), defaultIndex: d === i ? null : d !== null && d > i ? d - 1 : d })
  }

  async function save() {
    setBusy(true); setErrors({})
    try {
      const body: LabelSetInput = draft
      await request(id === null ? API : `${API}/${id}`, id === null ? 'POST' : 'PUT', body)
      toast.success(id === null ? 'Label ditambahkan.' : 'Label tersimpan.')
      onDone()
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) setErrors(fields)
      else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan label.')
    } finally { setBusy(false) }
  }

  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
    <DialogHeader><DialogTitle>{id === null ? 'Tambah Label' : 'Edit Label'}</DialogTitle>
      <DialogDescription>Order tanpa pilihan memakai status default. Menghapus status mengembalikan ordernya ke default.</DialogDescription></DialogHeader>
    <div className="space-y-1.5">
      <Label htmlFor="label-name">Nama label</Label>
      <Input id="label-name" autoFocus maxLength={LABEL_LIMITS.name} value={draft.name} placeholder="mis. Produksi" onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={!!errors.name || undefined} />
      {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
    </div>
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium">Status</legend>
      {draft.statuses.map((s, i) => <div key={i} className="flex items-center gap-1.5">
        <input type="radio" name="default" aria-label={`Jadikan ${s.name || 'status ini'} default`} title="Default" checked={draft.defaultIndex === i} onChange={() => setDraft({ ...draft, defaultIndex: i })} />
        <Input className="h-8 min-w-0 flex-1" maxLength={LABEL_LIMITS.name} value={s.name} placeholder={`Status ${i + 1}`} aria-label={`Nama status ${i + 1}`} onChange={(e) => setStatus(i, { name: e.target.value })} />
        <span className={cn('size-3 shrink-0 rounded-full', DOT[s.color])} aria-hidden />
        <select className="h-8 w-28 rounded-md border border-input bg-background px-1.5 text-sm" aria-label={`Warna status ${i + 1}`} value={s.color} onChange={(e) => setStatus(i, { color: e.target.value as LabelColor })}>
          {LABEL_COLORS.map((c) => <option key={c} value={c}>{LABEL_COLOR_NAMES[c]}</option>)}
        </select>
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naikkan"><ArrowUp /></Button>
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={i === draft.statuses.length - 1} onClick={() => move(i, 1)} aria-label="Turunkan"><ArrowDown /></Button>
        <Button type="button" size="icon" variant="ghost" className="size-8" disabled={draft.statuses.length === 1} onClick={() => remove(i)} aria-label="Hapus status"><X /></Button>
      </div>)}
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button type="button" size="sm" variant="outline" disabled={draft.statuses.length >= LABEL_LIMITS.statuses}
          onClick={() => setDraft({ ...draft, statuses: [...draft.statuses, { id: null, name: '', color: LABEL_COLORS[draft.statuses.length % LABEL_COLORS.length]! }] })}><Plus />Tambah Status</Button>
        <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => setDraft({ ...draft, defaultIndex: null })}>Tanpa default</button>
      </div>
      <p className="text-xs text-muted-foreground">Bulatan di kiri menandai status default.</p>
      {(errors.statuses || errors.defaultIndex) && <p className="text-sm text-destructive">{errors.statuses ?? errors.defaultIndex}</p>}
    </fieldset>
    <DialogFooter><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
  </form>
}
