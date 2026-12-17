/** @jsxImportSource react */
// Sections of the card sheet: cheers, people and label pickers, attachments, checklists, and comments.
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarClock, Check, Copy, Download, FileIcon, ImageIcon, MoreHorizontal, Pencil, Plus, Reply, SmilePlus, Trash2, Upload, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { cn } from '@/ui/utils'
import { LABEL_COLORS, type CardDetail, type CheerSummary, type CheerTarget, type FileTarget, type Checklist, type ChecklistItem, type Comment, type FileInfo, type Label, type LabelColor } from '../../contract-tasks'
import type { RichDoc } from '../../richtext'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { NameDialog } from '../board/BoardTools'
import { create, PendingRow, useCreations } from '../Creates'
import { Avatars, LabelChip, type People } from '../board/CardTile'
import { fileSize, relativeTime, shortDue } from '../format'
import { PersonAvatar } from '../people'
import { RichEditor, RichView, type Mentionable } from '../RichText'
import { LABEL_COLOR_NAMES, LABEL_STYLES } from '../styles'
import { act, changeItem, createLabel, fileUrl, roomKey } from '../tasks'
import { useUploads } from '../Uploads'
import { useCheers } from '../reactions'
import { useSends, sendEntry, type PendingSend } from '../sends'
import { SendFeedback } from '../chat/SendFeedback'
import { useMe } from '../me'
import { PeoplePicker } from '../pickers'
import { MomentPicker } from '../DatePicker'

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="space-y-2">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{title}</h3>{action}</div>
    {children}
  </section>
}

// ---- Cheers ----

const QUICK_CHEERS = ['👍', '❤️', '🎉', '🙏', '💪', '👏']

/** Cheers of a card, comment, or attachment: tap one to add or take back mine; + picks another. */
export function Cheers({ target, id, cheers: confirmed, disabled = false, compact = false }: { target: CheerTarget; id: number; cheers: CheerSummary[]; disabled?: boolean; compact?: boolean }) {
  const { cheers, toggle } = useCheers(target, id, confirmed)
  return <div className="flex flex-wrap items-center gap-1">
    {cheers.map(cheer => <button key={cheer.content} type="button" disabled={disabled} onClick={() => toggle(cheer.content)} title={cheer.names.join(', ')}
      aria-pressed={cheer.mine} aria-label={`${cheer.content} ${cheer.count}: ${cheer.names.join(', ')}`}
      className={cn('flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', cheer.mine ? 'border-primary bg-primary/10' : 'hover:bg-accent')}>
      <span>{cheer.content}</span><span className="text-muted-foreground">{cheer.count}</span>
    </button>)}
    {!disabled && <Popover>
      <PopoverTrigger asChild><Button variant="ghost" size="sm" className={cn('h-6 px-1.5 text-muted-foreground', compact && 'h-6')} aria-label="Beri apresiasi"><SmilePlus className="size-4" />{!cheers.length && !compact && <span className="text-xs">Apresiasi</span>}</Button></PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <div className="flex gap-1">{QUICK_CHEERS.map(emoji => <button key={emoji} type="button" className="rounded p-1 text-lg hover:bg-accent" onClick={() => toggle(emoji)} aria-label={`Apresiasi ${emoji}`}>{emoji}</button>)}</div>
        <form className="mt-2 flex gap-1" onSubmit={event => { event.preventDefault(); const input = (event.currentTarget.elements.namedItem('cheer') as HTMLInputElement); if (input.value.trim()) { toggle(input.value.trim()); input.value = '' } }}>
          <Input name="cheer" maxLength={16} placeholder="Mantap!" className="h-8 text-sm" aria-label="Apresiasi lain" />
          <Button size="sm" type="submit">Kirim</Button>
        </form>
      </PopoverContent>
    </Popover>}
  </div>
}

// ---- Pickers ----

/** Labels of the board, with inline creation ("Buat label …"). */
export function LabelPicker({ roomId, labels, value, onChange, disabled }: { roomId: number; labels: Label[]; value: number[]; onChange: (ids: number[]) => void; disabled: boolean }) {
  const [q, setQ] = useState('')
  const [color, setColor] = useState<LabelColor>('blue')
  // Labels being saved, shown as chosen at once (temporary negative IDs; `savedId` once the server answered).
  const [drafts, setDrafts] = useState<(Label & { savedId?: number })[]>([])
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(value)
  latest.current = value
  useEffect(() => { setDrafts(current => current.some(draft => labels.some(label => label.id === draft.savedId)) ? current.filter(draft => !labels.some(label => label.id === draft.savedId)) : current) }, [labels])
  const waiting = drafts.filter(draft => !labels.some(label => label.id === draft.savedId))
  const all = waiting.length ? [...labels, ...waiting].sort((a, b) => a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1) : labels
  const name = q.trim()
  const shown = all.filter(label => label.name.toLowerCase().includes(name.toLowerCase()))
  const exact = all.some(label => label.name.toLowerCase() === name.toLowerCase())
  function change(ids: number[]) {
    latest.current = ids // two saves may finish before the next render
    onChange(ids)
  }
  async function submitLabel(event: FormEvent) {
    event.preventDefault()
    if (!name || exact) return
    const draft: Label = { id: -Date.now(), name, color }
    setDrafts(current => [...current, draft])
    setQ('')
    input.current?.focus()
    const label = await createLabel(roomId, { name, color })
    if (!label) {
      setDrafts(current => current.filter(row => row.id !== draft.id))
      setQ(current => current || name)
      return
    }
    setDrafts(current => current.map(row => row.id === draft.id ? { ...row, savedId: label.id } : row))
    change([...new Set([...latest.current, label.id])])
  }
  const chosen = all.filter(label => label.id < 0 || value.includes(label.id))
  return <div className="flex flex-wrap items-center gap-1">
    {chosen.map(label => <LabelChip key={label.id} label={label} className="text-xs" />)}
    {!disabled && <Popover>
      <PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-6 px-1.5 text-muted-foreground" aria-label="Ubah label"><Plus className="size-3.5" />{chosen.length ? '' : 'Label'}</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-2 p-2">
        <form onSubmit={submitLabel}><Input ref={input} value={q} onChange={event => setQ(event.target.value)} placeholder="Cari atau buat label…" maxLength={40} className="h-8" aria-label="Label" /></form>
        <ul className="max-h-48 overflow-y-auto">{shown.map(label => <li key={label.id}>
          <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-accent">
            <Checkbox disabled={label.id < 0} checked={label.id < 0 || value.includes(label.id)} onCheckedChange={on => change(on ? [...value, label.id] : value.filter(id => id !== label.id))} />
            <LabelChip label={label} className="text-xs" />
          </label>
        </li>)}</ul>
        {name && !exact && <form onSubmit={submitLabel} className="space-y-2 border-t pt-2">
          <div className="flex flex-wrap gap-1">{LABEL_COLORS.map(option => <button key={option} type="button" aria-label={LABEL_COLOR_NAMES[option]} aria-pressed={color === option}
            onClick={() => setColor(option)} className={cn('size-6 rounded', LABEL_STYLES[option], color === option && 'ring-2 ring-primary ring-offset-1')} />)}</div>
          <Button type="submit" size="sm" className="w-full">{`Buat label "${name}"`}</Button>
        </form>}
      </PopoverContent>
    </Popover>}
  </div>
}

/** A start or due time, in the company's time zone (`danger`: an overdue due date). */
export function TimeInput({ value, onChange, timeZone, label, disabled, danger }: { value: number | null; onChange: (at: number | null) => void; timeZone: string; label: string; disabled?: boolean; danger?: boolean }) {
  return <MomentPicker value={value} onChange={onChange} timeZone={timeZone} label={label} disabled={disabled} danger={danger} placeholder="Atur tanggal" />
}

// ---- Attachments ----

/** Upload by button, drag and drop, or pasting an image. */
export function DropZone({ onFiles, disabled, children }: { onFiles: (files: File[]) => void; disabled: boolean; children: ReactNode }) {
  const [over, setOver] = useState(false)
  if (disabled) return <>{children}</>
  return <div onDragOver={(event: DragEvent) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
    onDrop={(event: DragEvent) => { event.preventDefault(); setOver(false); onFiles([...event.dataTransfer.files]) }}
    onPaste={(event: ClipboardEvent) => { const files = [...event.clipboardData.files]; if (files.length) { event.preventDefault(); onFiles(files) } }}
    className={cn('rounded-lg', over && 'ring-2 ring-primary ring-offset-2')}>{children}</div>
}

/** Attachments of a card, a checklist item, an announcement, or a document (`card` only for a card's cover). */
export function Attachments({ files, card = null, archived = card?.archived ?? false, canEdit, meId, leader, targetType = 'card', targetId, where = 'tugas ini' }: {
  files: FileInfo[]; card?: CardDetail | null; archived?: boolean; canEdit: boolean; meId: number; leader: boolean; targetType?: FileTarget; targetId: number; where?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const { busy, feedback, send } = useUploads(targetType, targetId, canEdit)
  const [removing, setRemoving] = useState<FileInfo | null>(null)
  const [renaming, setRenaming] = useState<FileInfo | null>(null)
  return <DropZone onFiles={files => void send(files)} disabled={!canEdit}>
    <div className="space-y-2">
      {files.length > 0 && <ul className="grid gap-2 sm:grid-cols-2">{files.map(file => {
        const mayChange = canEdit && (leader || file.createdBy?.id === meId)
        return <li key={file.id} className="flex items-center gap-2 rounded-lg border p-2">
          <a href={fileUrl(file.id)} target="_blank" rel="noopener" className="shrink-0">
            {file.kind === 'image'
              ? <img src={fileUrl(file.id)} alt="" loading="lazy" className="size-12 rounded object-cover" />
              : <span className="flex size-12 items-center justify-center rounded bg-muted"><FileIcon className="size-5 text-muted-foreground" /></span>}
          </a>
          <div className="min-w-0 flex-1">
            <a href={fileUrl(file.id)} target="_blank" rel="noopener" className="block truncate text-sm font-medium hover:underline">{file.name}</a>
            <p className="truncate text-xs text-muted-foreground">{fileSize(file.size)} · {file.createdBy?.fullName ?? 'Mantan anggota'}{card?.cover === file.id ? ' · Sampul' : ''}</p>
            <Cheers target="file" id={file.id} cheers={file.cheers} compact disabled={archived} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7" aria-label={`Aksi untuk ${file.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><a href={fileUrl(file.id, true)}><Download />Unduh</a></DropdownMenuItem>
              {canEdit && card && targetType === 'card' && file.kind === 'image' && <DropdownMenuItem onSelect={() => void act(`/api/ruangtim/cards/${card.id}`, 'PATCH', { cover: card.cover === file.id ? null : file.id })}>
                <ImageIcon />{card.cover === file.id ? 'Lepas sampul' : 'Jadikan sampul'}</DropdownMenuItem>}
              {mayChange && <DropdownMenuItem onSelect={() => setRenaming(file)}><Pencil />Ganti nama</DropdownMenuItem>}
              {mayChange && <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(file)}><Trash2 />Hapus</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      })}</ul>}
      {feedback}
      {canEdit && <div className="flex items-center gap-2">
        <input ref={input} type="file" multiple hidden onChange={event => { void send([...(event.target.files ?? [])]); event.target.value = '' }} />
        <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={busy}><Upload />{busy ? 'Mengunggah…' : 'Unggah'}</Button>
        <span className="hidden text-xs text-muted-foreground sm:inline">atau seret berkas ke sini, atau tempel gambar</span>
      </div>}
    </div>
    <ConfirmDialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null) }} title="Hapus lampiran?" destructive confirmLabel="Hapus lampiran"
      description={`"${removing?.name}" hilang dari ${where} untuk semua orang.`}
      onConfirm={async () => { if (removing && await act(`/api/ruangtim/files/${removing.id}`, 'DELETE')) toast.success('Lampiran dihapus.'); setRemoving(null) }} />
    <NameDialog title="Ganti nama berkas" value={renaming?.name ?? ''} open={!!renaming} onOpenChange={open => { if (!open) setRenaming(null) }} maxLength={200}
      onSave={name => { if (renaming && name !== renaming.name) void act(`/api/ruangtim/files/${renaming.id}`, 'PATCH', { name }) }} />
  </DropZone>
}

// ---- Checklists ----

function ItemRow({ item, checklist, checklists, card, canEdit, meId, people, peopleById, timeZone, leader }: {
  item: ChecklistItem; checklist: Checklist; checklists: Checklist[]; card: CardDetail; canEdit: boolean; meId: number; people: Mentionable[]; peopleById: People; timeZone: string; leader: boolean
}) {
  const path = `/api/ruangtim/checklist-items/${item.id}`
  const mayTick = canEdit || item.members.includes(meId)
  const [dates, setDates] = useState(false)
  const [files, setFiles] = useState(false)
  const index = checklist.items.indexOf(item)
  const [renaming, setRenaming] = useState(false)
  return <li className="group space-y-1 rounded-md px-1 py-1 hover:bg-accent/40">
    <div className="flex items-start gap-2">
      <Checkbox className="mt-0.5" checked={item.completed} disabled={!mayTick} aria-label={item.name} onCheckedChange={on => void changeItem(card, item.id, { completed: on === true })} />
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm break-words', item.completed && 'text-muted-foreground line-through')}>{item.name}</p>
        {(item.members.length > 0 || item.dueAt !== null || item.files.length > 0) && <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Avatars ids={item.members} people={peopleById} />
          {item.dueAt !== null && <span className={cn(!item.completed && item.dueAt < Date.now() && 'text-destructive')}>{shortDue(item.dueAt, timeZone)}</span>}
          {item.files.length > 0 && <button type="button" className="hover:underline" onClick={() => setFiles(open => !open)}>{item.files.length} lampiran</button>}
        </div>}
      </div>
      {canEdit && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7 opacity-60 group-hover:opacity-100" aria-label={`Aksi untuk ${item.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => setRenaming(true)}><Pencil />Ganti nama</DropdownMenuItem>
          <PeoplePicker people={people} value={item.members} onChange={members => void changeItem(card, item.id, { members })} title="Anggota item"
            trigger={<DropdownMenuItem onSelect={event => event.preventDefault()}><UserPlus />Anggota</DropdownMenuItem>} />
          <DropdownMenuItem onSelect={() => setDates(open => !open)}><CalendarClock />Tanggal</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setFiles(true)}><Upload />Lampiran</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={index === 0} onSelect={() => void act(path, 'PATCH', { index: index - 1 })}><ArrowUp />Naik</DropdownMenuItem>
          <DropdownMenuItem disabled={index === checklist.items.length - 1} onSelect={() => void act(path, 'PATCH', { index: index + 1 })}><ArrowDown />Turun</DropdownMenuItem>
          {checklists.length > 1 && <DropdownMenuSub>
            <DropdownMenuSubTrigger>Pindah ke ceklis</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>{checklists.filter(other => other.id !== checklist.id).map(other =>
              <DropdownMenuItem key={other.id} onSelect={() => void act(path, 'PATCH', { checklistId: other.id })}>{other.name}</DropdownMenuItem>)}</DropdownMenuSubContent>
          </DropdownMenuSub>}
          <DropdownMenuItem onSelect={() => { create({ kind: 'item', parent: checklist.id, name: item.name, path: `${path}/copy`, body: {} }) }}><Copy />Salin</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => void act(path, 'DELETE')}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
    {dates && <div className="flex flex-wrap items-center gap-2 pl-6 text-xs">
      <span>Mulai</span><TimeInput value={item.startAt} timeZone={timeZone} label="Mulai item" onChange={startAt => void changeItem(card, item.id, { startAt })} />
      <span>Tenggat</span><TimeInput value={item.dueAt} timeZone={timeZone} label="Tenggat item" onChange={dueAt => void changeItem(card, item.id, { dueAt })} />
    </div>}
    {files && <div className="pl-6"><Attachments files={item.files} card={card} canEdit={mayTick} meId={meId} leader={leader} targetType="checklist_item" targetId={item.id} /></div>}
    <NameDialog title="Ganti nama item" value={item.name} open={renaming} onOpenChange={setRenaming} maxLength={200} onSave={name => { if (name !== item.name) void act(path, 'PATCH', { name }) }} />
  </li>
}

function AddItem({ checklist, canEdit }: { checklist: Checklist; canEdit: boolean }) {
  const [name, setName] = useState('')
  const pending = useCreations('item', checklist.id, checklist.items)
  function submit(event: FormEvent) {
    event.preventDefault()
    if (name.trim() && create({ kind: 'item', parent: checklist.id, name: name.trim(), path: `/api/ruangtim/checklists/${checklist.id}/items`, body: { name } })) {
      setName('')
      const input = event.currentTarget.querySelector('input')
      requestAnimationFrame(() => { if (document.activeElement === input) input?.scrollIntoView({ block: 'nearest' }) })
    }
  }
  return <>
    {pending.map(row => <PendingRow key={row.clientId} row={row} className="ml-6" />)}
    {canEdit && <form onSubmit={submit} className="flex gap-2 pl-6">
      <Input value={name} onChange={event => setName(event.target.value)} placeholder="Tambah item, lalu Enter" maxLength={200} className="h-8 text-sm" aria-label={`Item baru di ${checklist.name}`} />
    </form>}
  </>
}

export function Checklists({ card, canEdit, meId, people, peopleById, timeZone, leader }: { card: CardDetail; canEdit: boolean; meId: number; people: Mentionable[]; peopleById: People; timeZone: string; leader: boolean }) {
  const pending = useCreations('checklist', card.id, card.checklists)
  const count = card.checklists.length + pending.filter(row => row.status !== 'failed').length
  const [renaming, setRenaming] = useState<Checklist | null>(null)
  function add() {
    const name = count ? `Ceklis ${count + 1}` : 'Ceklis'
    create({ kind: 'checklist', parent: card.id, name, path: `/api/ruangtim/cards/${card.id}/checklists`, body: { name } })
  }
  return <Section title="Ceklis" action={canEdit && <Button size="sm" variant="ghost" onClick={add}><Plus />Ceklis</Button>}>
    {!count && <p className="text-sm text-muted-foreground">Pecah tugas ini jadi langkah-langkah kecil.</p>}
    <div className="space-y-4">{card.checklists.map((checklist, index) => {
    const percent = checklist.total ? Math.round((checklist.completed / checklist.total) * 100) : 0
    return <div key={checklist.id} className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Check className="size-4 text-muted-foreground" />
        <p className="flex-1 text-sm font-medium">{checklist.name}</p>
        <span className="text-xs text-muted-foreground">{checklist.completed}/{checklist.total}</span>
        {canEdit && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-7" aria-label={`Aksi untuk ceklis ${checklist.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setRenaming(checklist)}><Pencil />Ganti nama</DropdownMenuItem>
            <DropdownMenuItem disabled={index === 0} onSelect={() => void act(`/api/ruangtim/checklists/${checklist.id}`, 'PATCH', { index: index - 1 })}><ArrowUp />Naik</DropdownMenuItem>
            <DropdownMenuItem disabled={index === card.checklists.length - 1} onSelect={() => void act(`/api/ruangtim/checklists/${checklist.id}`, 'PATCH', { index: index + 1 })}><ArrowDown />Turun</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { create({ kind: 'checklist', parent: card.id, name: `Salinan ${checklist.name}`, path: `/api/ruangtim/checklists/${checklist.id}/copy`, body: {} }) }}><Copy />Salin ceklis</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void act(`/api/ruangtim/checklists/${checklist.id}`, 'DELETE')}><Trash2 />Hapus ceklis</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${checklist.name}: ${percent}%`}>
        <div className={cn('h-full rounded-full motion-safe:transition-[width] motion-safe:duration-150', percent === 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${percent}%` }} />
      </div>
      <ul>{checklist.items.map(item => <ItemRow key={item.id} item={item} checklist={checklist} checklists={card.checklists} card={card} canEdit={canEdit} meId={meId} people={people} peopleById={peopleById} timeZone={timeZone} leader={leader} />)}</ul>
      <AddItem checklist={checklist} canEdit={canEdit} />
    </div>
  })}
    {pending.map(row => <PendingRow key={row.clientId} row={row} />)}
    <NameDialog title="Ganti nama ceklis" value={renaming?.name ?? ''} open={!!renaming} onOpenChange={open => { if (!open) setRenaming(null) }} maxLength={120}
      onSave={name => { if (renaming && name !== renaming.name) void act(`/api/ruangtim/checklists/${renaming.id}`, 'PATCH', { name }) }} />
    </div>
  </Section>
}

// ---- Comments ----

function CommentItem({ comment, people, canComment, onReply }: { comment: Comment; people: Mentionable[]; canComment: boolean; onReply?: () => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<RichDoc | null>(comment.content)
  const [removing, setRemoving] = useState(false)
  async function save() {
    if (!draft) return
    if (await act(`/api/ruangtim/comments/${comment.id}`, 'PATCH', { content: draft })) setEditing(false)
  }
  return <div className="flex gap-2.5">
    <PersonAvatar id={comment.author?.id ?? 0} name={comment.author?.fullName ?? 'Mantan anggota'} className="size-7" />
    <div className="min-w-0 flex-1 space-y-1">
      <p className="text-xs"><span className="font-medium">{comment.author?.fullName ?? 'Mantan anggota'}</span> <span className="text-muted-foreground">{relativeTime(comment.createdAt)}{comment.updatedAt > comment.createdAt + 1000 ? ' · diubah' : ''}</span></p>
      {editing
        ? <div className="space-y-1.5">
          <RichEditor initial={comment.content} people={people} minimal autoFocus onChange={setDraft} onSubmit={() => void save()} />
          <div className="flex gap-1.5"><Button size="sm" onClick={() => void save()} disabled={!draft}>Simpan</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Batal</Button></div>
        </div>
        : <RichView doc={comment.content} className="rounded-lg bg-muted/50 px-3 py-2" />}
      <div className="flex flex-wrap items-center gap-1">
        <Cheers target="comment" id={comment.id} cheers={comment.cheers} compact disabled={!canComment} />
        {canComment && onReply && <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-muted-foreground" onClick={onReply}><Reply className="size-3.5" />Balas</Button>}
        {comment.mine && canComment && !editing && <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-muted-foreground" onClick={() => setEditing(true)}>Ubah</Button>}
        {comment.canDelete && <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-muted-foreground" onClick={() => setRemoving(true)}>Hapus</Button>}
      </div>
    </div>
    <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Hapus komentar?" destructive confirmLabel="Hapus komentar"
      description={comment.replies.length ? `Komentar ini dan ${comment.replies.length} balasannya hilang untuk semua orang.` : 'Komentar ini hilang untuk semua orang.'}
      onConfirm={async () => { await act(`/api/ruangtim/comments/${comment.id}`, 'DELETE'); setRemoving(false) }} />
  </div>
}

function Composer({ path, people, parentId, placeholder, autoFocus }: { path: string; people: Mentionable[]; parentId?: number; placeholder: string; autoFocus?: boolean }) {
  const [doc, setDoc] = useState<RichDoc | null>(null)
  const [reset, setReset] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const version = useRef(0)
  const submitted = useRef(-1)
  function send(content = doc) {
    if (!content || submitted.current === version.current) return
    try {
      sendEntry(path, { kind: 'comment', content, parentId: parentId ?? null })
      submitted.current = version.current
      setDoc(null); setReset(count => count + 1); setError(null)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengirim. Draf tetap di sini.') }
  }
  return <div className="space-y-1.5">
    <RichEditor people={people} minimal placeholder={placeholder} onChange={value => { version.current++; setDoc(value); setError(null) }} onSubmit={value => send(value)} resetKey={reset} autoFocus={autoFocus} className="min-h-12" />
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">@ untuk menyebut · Ctrl+Enter untuk kirim</span>
      <Button size="sm" disabled={!doc} onClick={() => send()}>Kirim</Button>
    </div>
  </div>
}

function PendingComment({ send, disabled }: { send: PendingSend; disabled: boolean }) {
  if (send.content.kind !== 'comment') return null
  return <div className="space-y-1.5 rounded-lg border border-dashed p-3">
    <p className="text-xs font-medium">Kamu</p>
    <RichView doc={send.content.content} />
    <SendFeedback send={send} disabled={disabled} />
  </div>
}

/** Comments of an item; query parameters remain part of the thread (including an event occurrence). */
export function Comments(props: { path: string; empty?: string; comments: Comment[]; people: Mentionable[]; canComment: boolean; focus?: boolean }) {
  const { data: me } = useMe()
  return <CommentThread key={`${me?.id}:${props.path}`} {...props} />
}

function CommentThread({ path, comments, people, canComment, focus = false, empty = 'Belum ada komentar. Tanya atau beri kabar di sini, supaya tidak tenggelam di chat.' }: { path: string; empty?: string; comments: Comment[]; people: Mentionable[]; canComment: boolean; focus?: boolean }) {
  const [replying, setReplying] = useState<number[]>([])
  const pending = useSends(path, comments.flatMap(comment => [comment, ...comment.replies]))
  const replyTo = (id: number) => setReplying(list => list.includes(id) ? list : [...list, id])
  return <div className="space-y-4">
    {comments.length === 0 && pending.length === 0 && <p className="text-sm text-muted-foreground">{empty}</p>}
    {comments.map(comment => {
      const replies = pending.filter(send => send.content.kind === 'comment' && send.content.parentId === comment.id)
      return <div key={comment.id} className="space-y-3">
        <CommentItem comment={comment} people={people} canComment={canComment} onReply={() => replyTo(comment.id)} />
        {(comment.replies.length > 0 || replies.length > 0 || replying.includes(comment.id)) && <div className="ml-9 space-y-3 border-l pl-3">
          {comment.replies.map(reply => <CommentItem key={reply.id} comment={reply} people={people} canComment={canComment} onReply={() => replyTo(comment.id)} />)}
          {replies.map(send => <PendingComment key={send.clientId} send={send} disabled={!canComment} />)}
          {canComment && replying.includes(comment.id) && <Composer key={comment.id} path={path} people={people} parentId={comment.id} placeholder={`Balas ${comment.author?.fullName ?? ''}…`} autoFocus={replying.at(-1) === comment.id} />}
        </div>}
      </div>
    })}
    {pending.filter(send => {
      const content = send.content
      return content.kind === 'comment' && (content.parentId === null || !comments.some(comment => comment.id === content.parentId))
    }).map(send => <PendingComment key={send.clientId} send={send} disabled={!canComment} />)}
    {canComment && <Composer path={path} people={people} placeholder="Tulis komentar…" autoFocus={focus} />}
  </div>
}
