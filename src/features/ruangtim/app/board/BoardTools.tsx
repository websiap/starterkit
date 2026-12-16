/** @jsxImportSource react */
// What sits around the board: the filter dialog, the archive pages, a list's menu, "+ List", and "+ Buat tugas".
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Archive, Circle, CircleCheck, CircleX, MoreHorizontal, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label as FieldLabel } from '@/ui/components/label'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { LIST_TYPE_LABELS, LIST_TYPES, type BoardList, type CardSummary, type Label, type ListType } from '../../contract-tasks'
import { undoToast } from '../feedback'
import { create } from '../Creates'
import { dateFormat, dayKey, dueState } from '../format'
import { act, roomKey, useArchive } from '../tasks'
import { LabelChip } from './CardTile'

// ---- Filter ----

export type DueFilter = 'all' | 'overdue' | 'today' | 'soon' | 'none'
export type BoardFilter = { q: string; labels: number[]; members: number[]; due: DueFilter }
export const NO_FILTER: BoardFilter = { q: '', labels: [], members: [], due: 'all' }
export const filterCount = (filter: BoardFilter) => (filter.q.trim() ? 1 : 0) + filter.labels.length + filter.members.length + (filter.due === 'all' ? 0 : 1)

const DUE_OPTIONS: [DueFilter, string][] = [['all', 'Semua'], ['overdue', 'Terlambat'], ['today', 'Hari ini'], ['soon', 'Segera (3 hari)'], ['none', 'Tanpa tenggat']]

export function matches(card: CardSummary, filter: BoardFilter, timeZone: string, now = Date.now()) {
  if (filter.q.trim() && !card.name.toLowerCase().includes(filter.q.trim().toLowerCase())) return false
  if (filter.labels.length && !filter.labels.some(id => card.labels.includes(id))) return false
  if (filter.members.length && !filter.members.some(id => card.members.includes(id))) return false
  if (filter.due === 'all') return true
  const open = card.completeType === 'todo'
  const state = dueState(card.dueAt, timeZone, now)
  if (filter.due === 'none') return card.dueAt === null
  if (!open) return false
  if (filter.due === 'today') return state === 'today' || (state === 'overdue' && dayKey(card.dueAt!, timeZone) === dayKey(now, timeZone))
  if (filter.due === 'soon') return state === 'today' || state === 'soon'
  return state === 'overdue'
}

export function FilterDialog({ open, onOpenChange, value, onApply, labels, people }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: BoardFilter
  onApply: (filter: BoardFilter) => void
  labels: Label[]
  people: { id: number; fullName: string }[]
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { if (open) setDraft(value) }, [open, value])
  const toggle = (key: 'labels' | 'members', id: number) => setDraft(current => ({ ...current, [key]: current[key].includes(id) ? current[key].filter(x => x !== id) : [...current[key], id] }))
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>Filter tugas</DialogTitle><DialogDescription>Hanya tugas yang cocok yang ditampilkan.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5"><FieldLabel htmlFor="filter-q">Nama</FieldLabel><Input id="filter-q" value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} placeholder="Cari nama tugas…" /></div>
        <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Tenggat</legend>
          <div className="flex flex-wrap gap-1.5">{DUE_OPTIONS.map(([key, label]) => <Button key={key} type="button" size="sm" variant={draft.due === key ? 'default' : 'outline'} onClick={() => setDraft({ ...draft, due: key })}>{label}</Button>)}</div>
        </fieldset>
        {labels.length > 0 && <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Label</legend>
          <div className="flex flex-wrap gap-1.5">{labels.map(label => <button key={label.id} type="button" aria-pressed={draft.labels.includes(label.id)} onClick={() => toggle('labels', label.id)}
            className={cn('rounded ring-offset-2 ring-offset-background', draft.labels.includes(label.id) && 'ring-2 ring-primary')}><LabelChip label={label} className="text-xs" /></button>)}</div>
        </fieldset>}
        <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Anggota</legend>
          <div className="max-h-40 space-y-1 overflow-y-auto">{people.map(person => <label key={person.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={draft.members.includes(person.id)} onCheckedChange={() => toggle('members', person.id)} />{person.fullName}
          </label>)}</div>
        </fieldset>
      </div>
      <DialogFooter className="gap-2">
        <Button variant="outline" onClick={() => { onApply(NO_FILTER); onOpenChange(false) }}>Hapus filter</Button>
        <Button onClick={() => { onApply(draft); onOpenChange(false) }}>Terapkan</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

// ---- Archives ----

/** "Arsip tugas" and "Arsip list": search, restore. */
export function ArchiveDialog({ roomId, kind, open, onOpenChange, canRestoreLists, timeZone, onOpenCard }: {
  roomId: number
  kind: 'cards' | 'lists'
  open: boolean
  onOpenChange: (open: boolean) => void
  canRestoreLists: boolean
  timeZone: string
  onOpenCard: (id: number) => void
}) {
  const [q, setQ] = useState('')
  const { data = [], isFetching } = useArchive(roomId, kind, q, open)
  const date = dateFormat(timeZone)
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{kind === 'cards' ? 'Arsip tugas' : 'Arsip list'}</DialogTitle>
        <DialogDescription>{kind === 'cards' ? 'Tugas yang diarsipkan. Buka untuk melihat atau memulihkannya.' : 'List yang diarsipkan beserta tugas di dalamnya.'}</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={event => setQ(event.target.value)} placeholder="Cari nama…" className="pl-8" aria-label="Cari di arsip" />
      </div>
      <ul className="divide-y">
        {data.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{isFetching ? 'Memuat…' : 'Arsip kosong.'}</li>}
        {data.map(row => <li key={row.id} className="flex items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{row.name}</p>
            <p className="text-xs text-muted-foreground">{'listName' in row ? `${row.listName} · ` : `${row.cards} tugas · `}diarsipkan {date.format(row.archivedAt)}</p>
          </div>
          {'listName' in row
            ? <Button size="sm" variant="outline" onClick={() => { onOpenChange(false); onOpenCard(row.id) }}>Buka</Button>
            : canRestoreLists && <Button size="sm" variant="outline" onClick={() => void act(`/api/ruangtim/lists/${row.id}`, 'PATCH', { archived: false }, 'List dipulihkan.')}><RotateCcw />Pulihkan</Button>}
        </li>)}
      </ul>
    </DialogContent>
  </Dialog>
}

// ---- Lists ----

/** Where a card stands: not started (the board's first open list), in progress (a later open list), done, or cancelled. */
export type Stage = 'todo' | 'doing' | 'done' | 'blocked'

type ListLike = { id: number; completeType: ListType }

/** The stage a list stands for, by its type and, for an open list, whether it is the board's first open list. */
export function stageOf(list: ListLike, lists: ListLike[]): Stage {
  if (list.completeType !== 'todo') return list.completeType
  return lists.find(other => other.completeType === 'todo')?.id === list.id ? 'todo' : 'doing'
}

export const STAGE_LABELS: Record<Stage, string> = { todo: 'Belum mulai', doing: 'Sedang dikerjakan', done: 'Selesai', blocked: 'Batal' }

/** One icon per stage, so the stage reads at a glance: empty, half, checked, crossed. */
export function StatusIcon({ stage, className }: { stage: Stage; className?: string }) {
  const label = STAGE_LABELS[stage]
  if (stage === 'done') return <CircleCheck className={cn('size-4 shrink-0 text-success', className)} aria-label={label} />
  if (stage === 'blocked') return <CircleX className={cn('size-4 shrink-0 text-muted-foreground', className)} aria-label={label} />
  if (stage === 'todo') return <Circle className={cn('size-4 shrink-0 text-muted-foreground', className)} aria-label={label} />
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" role="img" aria-label={label} className={cn('size-4 shrink-0 text-amber-500', className)}>
    <circle cx="12" cy="12" r="10" /><path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor" stroke="none" />
  </svg>
}

/** Asks for a new name (lists, checklists, items, files). */
export function NameDialog({ title, value, open, onOpenChange, onSave, maxLength }: { title: string; value: string; open: boolean; onOpenChange: (open: boolean) => void; onSave: (name: string) => void; maxLength: number }) {
  const [name, setName] = useState(value)
  useEffect(() => { if (open) setName(value) }, [open, value])
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); if (name.trim()) { onSave(name.trim()); onOpenChange(false) } }} className="space-y-4">
        <Input value={name} onChange={event => setName(event.target.value)} maxLength={maxLength} autoFocus aria-label="Nama" />
        <DialogFooter><Button type="submit" disabled={!name.trim()}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** A list's ⋯ menu: rename, type, archive the list or only its cards (both undoable). */
export function ListMenu({ list, cardCount }: { list: BoardList; cardCount: number }) {
  const [renaming, setRenaming] = useState(false)
  const path = `/api/ruangtim/lists/${list.id}`
  async function setType(type: ListType) {
    if (type === list.completeType) return
    if (await act(path, 'PATCH', { completeType: type })) {
      toast.success(type === 'done' ? `Tugas di "${list.name}" kini dihitung selesai di laporan.` : `Jenis list diubah ke ${LIST_TYPE_LABELS[type]}.`)
    }
  }
  async function archiveList() {
    if (await act(path, 'PATCH', { archived: true })) undoToast(`List "${list.name}" diarsipkan.`, () => act(path, 'PATCH', { archived: false }))
  }
  async function archiveCards() {
    const result = await act<{ cardIds: number[] }>(`${path}/archive-cards`, 'POST')
    if (result?.cardIds.length) {
      undoToast(`${result.cardIds.length} tugas diarsipkan.`, () => Promise.all(result.cardIds.map(id => act(`/api/ruangtim/cards/${id}`, 'PATCH', { archived: false }))))
    }
  }
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7" aria-label={`Menu list ${list.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onSelect={() => setRenaming(true)}><Pencil />Ganti nama</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Jenis: {LIST_TYPE_LABELS[list.completeType]}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-64">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Laporan menghitung tugas di list "Selesai" sebagai selesai, dan "Batal" tidak dinilai.</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={list.completeType} onValueChange={value => void setType(value as ListType)}>
              {LIST_TYPES.map(type => <DropdownMenuRadioItem key={type} value={type}>{LIST_TYPE_LABELS[type]}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!cardCount} onSelect={() => void archiveCards()}><Archive />Arsipkan semua tugas ({cardCount})</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void archiveList()}><Trash2 />Arsipkan list</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <NameDialog title="Ganti nama list" value={list.name} open={renaming} onOpenChange={setRenaming} maxLength={80} onSave={name => void act(path, 'PATCH', { name })} />
  </>
}

/** "+ List": name and type. */
export function NewList({ roomId, className }: { roomId: number; className?: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<ListType>('todo')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    if (!create({ kind: 'list', parent: roomId, name: name.trim(), path: `${roomKey(roomId)}/lists`, body: { name, completeType: type } })) return
    setName(''); setType('todo'); setOpen(false)
  }
  return <>
    <Button variant="outline" size="sm" className={className} onClick={() => setOpen(true)}><Plus />Tambah list</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>List baru</DialogTitle><DialogDescription>Ditambahkan di ujung kanan papan.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5"><FieldLabel htmlFor="list-name">Nama</FieldLabel><Input id="list-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} autoFocus placeholder="Review klien" /></div>
          <div className="space-y-1.5"><FieldLabel>Jenis</FieldLabel>
            <Tabs value={type} onValueChange={value => setType(value as ListType)}><TabsList className="w-full">{LIST_TYPES.map(option => <TabsTrigger key={option} value={option}>{LIST_TYPE_LABELS[option]}</TabsTrigger>)}</TabsList></Tabs>
            <p className="text-xs text-muted-foreground">"Selesai": tugas di sini dihitung selesai. "Batal": tidak dinilai di laporan.</p>
          </div>
          <DialogFooter><Button type="submit" disabled={!name.trim()}>Buat list</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>
}

/** "+ Buat tugas" at the end of a list: type a name, Enter adds and keeps the box open, Escape closes it. */
export function QuickAdd({ listId, className }: { listId: number; className?: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  function add() {
    if (!name.trim()) return
    if (!create({ kind: 'card', parent: listId, name: name.trim(), path: '/api/ruangtim/cards', body: { listId, name } })) return
    setName('')
    box.current?.focus()
    requestAnimationFrame(() => { if (document.activeElement === box.current) box.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) })
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); add() }
    if (event.key === 'Escape') { setOpen(false); setName('') }
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={cn('flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground', className)}><Plus className="size-4" />Buat tugas</button>
  return <div className={cn('space-y-1.5', className)}>
    <Textarea ref={box} value={name} onChange={event => setName(event.target.value)} onKeyDown={onKey} autoFocus rows={2} maxLength={200}
      placeholder="Nama tugas, lalu Enter" aria-label="Nama tugas baru" className="min-h-0 resize-none bg-card text-sm" />
    <div className="flex gap-1.5">
      <Button size="sm" disabled={!name.trim()} onClick={add}>Tambah</Button>
      <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setName('') }}>Selesai</Button>
    </div>
  </div>
}
