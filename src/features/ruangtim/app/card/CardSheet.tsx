/** @jsxImportSource react */
// A card's sheet (SPEC "Card sheet"): beside the board on wide screens (the board stays visible and clickable; ↑/↓
// open the neighbouring cards), full screen on phones. Its status menu moves the card without drag and drop.
import { useEffect, useMemo, useState } from 'react'
import { Archive, ArchiveRestore, ChevronDown, ChevronUp, Copy, Eye, Lock, LockOpen, MoreHorizontal, MoveRight, Plus, Repeat, ShieldCheck, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { can } from '../../access'
import type { Me } from '../../contract'
import { WORKLOAD_LABELS, WORKLOAD_UNITS, type CardDetail, type WorkloadUnit } from '../../contract-tasks'
import type { RichDoc } from '../../richtext'
import { Avatars } from '../board/CardTile'
import { StatusIcon, stageOf } from '../board/BoardTools'
import { StatusMenu } from '../board/BoardViews'
import { SensitiveDialog, undoToast } from '../feedback'
import { relativeTime } from '../format'
import { RichEditor, RichView } from '../RichText'
import { act, cardKey, commentsKey, fileUrl, useBoard, useCard, useComments, useRoom } from '../tasks'
import { CopyDialog, MoveDialog } from './CardActions'
import { RepeatDialog } from './RepeatDialog'
import { ItemAccessDialog } from '../ItemAccess'
import { describeRule } from '../../recurrence'
import { dateTimeFormat } from '../format'
import { PeoplePicker } from '../pickers'
import { Attachments, Checklists, Cheers, Comments, LabelPicker, Section, TimeInput } from './CardParts'

function Title({ card, canEdit }: { card: CardDetail; canEdit: boolean }) {
  const [name, setName] = useState(card.name)
  useEffect(() => setName(card.name), [card.name])
  if (!canEdit) return <h2 className="text-xl font-semibold break-words">{card.name}</h2>
  const save = () => { const next = name.trim().replace(/\s+/g, ' '); if (next && next !== card.name) void act(cardKey(card.id), 'PATCH', { name: next }); else setName(card.name) }
  return <Textarea value={name} onChange={event => setName(event.target.value)} onBlur={save} rows={1} maxLength={200} aria-label="Nama tugas"
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); (event.target as HTMLTextAreaElement).blur() } }}
    className="min-h-0 resize-none border-transparent px-1 py-0.5 text-xl font-semibold shadow-none hover:border-input md:text-xl" />
}

function Description({ card, canEdit, people }: { card: CardDetail; canEdit: boolean; people: { id: number; fullName: string }[] }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<RichDoc | null>(card.description)
  async function save() {
    if (await act(cardKey(card.id), 'PATCH', { description: draft })) setEditing(false)
  }
  if (editing) return <div className="space-y-2">
    <RichEditor initial={card.description} people={people} autoFocus placeholder="Tulis catatan, @sebut orang…" onChange={setDraft} onSubmit={() => void save()} />
    <div className="flex gap-2"><Button size="sm" onClick={() => void save()}>Simpan</Button><Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(card.description) }}>Batal</Button></div>
  </div>
  if (!card.description) return canEdit
    ? <button type="button" className="w-full rounded-md border border-dashed px-3 py-3 text-left text-sm text-muted-foreground hover:bg-accent/40" onClick={() => setEditing(true)}>Tambah catatan: rincian, tautan, atau langkah kerja…</button>
    : <p className="text-sm text-muted-foreground">Tidak ada catatan.</p>
  return <div className={cn('rounded-md', canEdit && 'cursor-text hover:bg-accent/30')} onClick={() => { if (canEdit && !window.getSelection()?.toString()) setEditing(true) }}>
    <RichView doc={card.description} />
  </div>
}

function Workload({ card, canEdit }: { card: CardDetail; canEdit: boolean }) {
  const [value, setValue] = useState(card.workload ? String(card.workload.value) : '')
  const [unit, setUnit] = useState<WorkloadUnit>(card.workload?.unit ?? 'hour')
  useEffect(() => { setValue(card.workload ? String(card.workload.value) : ''); setUnit(card.workload?.unit ?? 'hour') }, [card.workload])
  const save = (nextValue = value, nextUnit = unit) => {
    const number = Number(nextValue.replace(',', '.'))
    const workload = nextValue.trim() && number > 0 ? { value: number, unit: nextUnit } : null
    if (JSON.stringify(workload) !== JSON.stringify(card.workload)) void act(cardKey(card.id), 'PATCH', { workload })
  }
  if (!canEdit) return <span className="text-sm">{card.workload ? `${card.workload.value} ${WORKLOAD_LABELS[card.workload.unit]}` : '—'}</span>
  return <div className="flex gap-1.5">
    <Input value={value} onChange={event => setValue(event.target.value)} onBlur={() => save()} inputMode="decimal" placeholder="—" aria-label="Bobot kerja" className="h-8 w-20 text-sm" />
    <Select value={unit} onValueChange={next => { setUnit(next as WorkloadUnit); if (value.trim()) save(value, next as WorkloadUnit) }}>
      <SelectTrigger className="h-8 w-24 text-sm" aria-label="Satuan bobot kerja"><SelectValue /></SelectTrigger>
      <SelectContent>{WORKLOAD_UNITS.map(option => <SelectItem key={option} value={option}>{WORKLOAD_LABELS[option]}</SelectItem>)}</SelectContent>
    </Select>
  </div>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[6.5rem_1fr] items-center gap-2 text-sm"><span className="text-muted-foreground">{label}</span><div className="min-w-0">{children}</div></div>
}

/** Seen once per open card (no refetch of everything). */
const markSeen = (id: number) => { void fetch(`/api/ruangtim/cards/${id}/seen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {}) }

export default function CardSheet({ cardId, me, onClose, onOpen, neighbours, focusComment = false }: {
  cardId: number
  me: Me
  onClose: () => void
  /** Opens another card in the sheet (a copy, a neighbour). */
  onOpen: (id: number, roomId: number) => void
  /** The cards before and after this one in its list, for ↑/↓. */
  neighbours?: { previous: number | null; next: number | null }
  /** Opens with the comment box focused ("Tindak lanjuti" from a report). */
  focusComment?: boolean
}) {
  const { data: card, error } = useCard(cardId)
  const { data: comments = [] } = useComments(cardId)
  const { data: room } = useRoom(card?.roomId ?? 0)
  const { data: board } = useBoard(card?.roomId ?? 0)
  const [moving, setMoving] = useState(false)
  const [copying, setCopying] = useState(false)
  const [secretAsk, setSecretAsk] = useState(false)
  const [repeating, setRepeating] = useState(false)
  const [access, setAccess] = useState(false)
  useEffect(() => markSeen(cardId), [cardId])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // A popover, menu, dialog, or the mention list already used this key (Radix and TipTap prevent its default).
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]')) return
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowUp' && neighbours?.previous && card) { event.preventDefault(); onOpen(neighbours.previous, card.roomId) }
      else if (event.key === 'ArrowDown' && neighbours?.next && card) { event.preventDefault(); onOpen(neighbours.next, card.roomId) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onOpen, neighbours, card])

  const people = useMemo(() => room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? [], [room])
  const peopleById = useMemo(() => new Map(people.map(person => [person.id, person.fullName])), [people])

  const frame = (content: React.ReactNode) => <aside role="dialog" aria-modal="false" aria-label={card?.name ?? 'Tugas'}
    className="fixed inset-0 z-40 flex flex-col bg-background md:inset-y-0 md:right-0 md:left-auto md:w-[min(640px,100vw)] md:border-l md:shadow-2xl">{content}</aside>

  if (error) return frame(<div className="space-y-4 p-6">
    <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
    <Button variant="outline" onClick={onClose}>Tutup</Button>
  </div>)
  if (!card) return frame(<div className="p-6 text-sm text-muted-foreground" role="status">Memuat…</div>)

  const canEdit = card.allowed.edit
  const leader = can(room?.myRole ?? 'member', 'item.edit')
  const list = board?.lists.find(l => l.id === card.listId)
  const stage = list && board ? stageOf(list, board.lists) : card.completeType
  const path = cardKey(card.id)

  async function archive() {
    if (await act(path, 'PATCH', { archived: true })) {
      onClose()
      undoToast(`"${card!.name}" diarsipkan.`, () => act(path, 'PATCH', { archived: false }))
    }
  }

  return frame(<>
    <header className="flex items-center gap-1 border-b px-3 py-2">
      <Button variant="ghost" size="icon" className="size-8" aria-label="Tugas sebelumnya (↑)" disabled={!neighbours?.previous} onClick={() => neighbours?.previous && onOpen(neighbours.previous, card.roomId)}><ChevronUp /></Button>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Tugas berikutnya (↓)" disabled={!neighbours?.next} onClick={() => neighbours?.next && onOpen(neighbours.next, card.roomId)}><ChevronDown /></Button>
      <div className="flex-1" />
      {board && card.allowed.move && !card.archived
        ? <StatusMenu board={board} card={card} roomId={card.roomId} trigger={<Button size="sm" variant={card.completeType === 'done' ? 'secondary' : 'outline'}><StatusIcon stage={stage} />{card.listName}<ChevronDown className="opacity-60" /></Button>} />
        : <Badge variant="outline"><StatusIcon stage={stage} className="size-3.5" />{card.listName}</Badge>}
      {(canEdit || !card.archived) && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label="Aksi tugas"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {canEdit && !card.archived && <DropdownMenuItem onSelect={() => setMoving(true)}><MoveRight />Pindahkan…</DropdownMenuItem>}
          {!card.archived && <DropdownMenuItem onSelect={() => setCopying(true)}><Copy />Salin…</DropdownMenuItem>}
          {canEdit && !card.archived && <DropdownMenuItem onSelect={() => setSecretAsk(true)}>{card.secret ? <><LockOpen />Jadikan publik…</> : <><Lock />Rahasiakan…</>}</DropdownMenuItem>}
          {canEdit && <><DropdownMenuSeparator />{card.archived
            ? <DropdownMenuItem onSelect={() => void act(path, 'PATCH', { archived: false }, 'Tugas dipulihkan.')}><ArchiveRestore />Pulihkan</DropdownMenuItem>
            : <DropdownMenuItem onSelect={() => void archive()}><Archive />Arsipkan</DropdownMenuItem>}</>}
        </DropdownMenuContent>
      </DropdownMenu>}
      <Button variant="ghost" size="icon" className="size-8" aria-label="Tutup (Esc)" onClick={onClose}><X /></Button>
    </header>
    <div className="flex-1 space-y-6 overflow-y-auto px-4 pt-4 pb-24 md:px-6 md:pb-8">
      {card.archived && <Alert><Archive className="size-4" /><AlertDescription>Tugas ini diarsipkan.</AlertDescription></Alert>}
      {card.cover !== null && <img src={fileUrl(card.cover)} alt="" className="max-h-56 w-full rounded-lg object-cover" />}
      <div className="space-y-1">
        <Title card={card} canEdit={canEdit} />
        <p className="px-1 text-xs text-muted-foreground">di {list?.name ?? card.listName} · {card.roomName} · dibuat {card.createdByName ?? 'Mantan anggota'}, {relativeTime(card.createdAt)}</p>
      </div>

      <div className="space-y-2.5">
        <Field label="Label"><LabelPicker roomId={card.roomId} labels={board?.labels ?? []} value={card.labels} disabled={!canEdit} onChange={ids => void act(path, 'PATCH', { labelIds: ids })} /></Field>
        <Field label="Anggota">
          <div className="flex items-center gap-2">
            <Avatars ids={card.members} people={peopleById} max={6} />
            {canEdit && <PeoplePicker people={people} value={card.members} onChange={ids => void act(path, 'PATCH', { memberIds: ids })}
              trigger={<Button variant="ghost" size="sm" className="h-7 px-1.5 text-muted-foreground" aria-label="Ubah anggota tugas"><UserPlus className="size-4" />{card.members.length ? '' : 'Tambah'}</Button>} />}
            {!canEdit && !card.members.length && <span className="text-muted-foreground">—</span>}
          </div>
        </Field>
        <Field label="Mulai"><TimeInput value={card.startAt} timeZone={me.company.timeZone} label="Tanggal mulai" disabled={!canEdit} onChange={at => void act(path, 'PATCH', { startAt: at })} /></Field>
        <Field label="Tenggat"><TimeInput value={card.dueAt} timeZone={me.company.timeZone} label="Tenggat" disabled={!canEdit} danger={card.completeType === 'todo' && card.dueAt !== null && card.dueAt < Date.now()} onChange={at => void act(path, 'PATCH', { dueAt: at })} /></Field>
        <Field label="Bobot kerja"><Workload card={card} canEdit={canEdit} /></Field>
        <Field label="Ulangi">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {card.recurrence
              ? <span className="flex items-center gap-1.5"><Repeat className="size-4" />{describeRule(card.recurrence.rule)} ke {card.recurrence.listName}
                {card.recurrence.nextRunAt && <span className="text-muted-foreground">· berikutnya {dateTimeFormat(me.company.timeZone).format(card.recurrence.nextRunAt)}</span>}</span>
              : !canEdit && <span className="text-muted-foreground">Tidak berulang</span>}
            {canEdit && !card.archived && <Button variant="ghost" size="sm" className="h-7 px-1.5 text-muted-foreground" onClick={() => setRepeating(true)}>{card.recurrence ? 'Ubah' : <><Repeat className="size-4" />Atur pengulangan</>}</Button>}
            {card.repeatOf && <span className="text-muted-foreground">Dibuat dari tugas berulang <button type="button" className="underline underline-offset-2" onClick={() => onOpen(card.repeatOf!.id, card.roomId)}>{card.repeatOf.name}</button></span>}
          </div>
        </Field>
        <Field label="Akses">{card.secret
          ? <span className="flex items-center gap-1.5"><Lock className="size-4" />Rahasia: {card.members.length} anggota tugas dan Administrator</span>
          : <span className="text-muted-foreground">Semua anggota {card.roomName}</span>}
          <Button variant="ghost" size="sm" className="ml-1 h-7 px-1.5 text-muted-foreground" onClick={() => setAccess(true)}><ShieldCheck className="size-4" />Peran khusus</Button></Field>
      </div>

      <Section title="Catatan"><Description key={card.id} card={card} canEdit={canEdit} people={people} /></Section>

      <Section title="Ceklis" action={canEdit && <Button size="sm" variant="ghost" onClick={() => void act(`${path}/checklists`, 'POST', { name: card.checklists.length ? `Ceklis ${card.checklists.length + 1}` : 'Ceklis' })}><Plus />Ceklis</Button>}>
        {card.checklists.length
          ? <Checklists card={card} canEdit={canEdit} meId={me.id} people={people} peopleById={peopleById} timeZone={me.company.timeZone} leader={leader} />
          : <p className="text-sm text-muted-foreground">Pecah tugas ini jadi langkah-langkah kecil.</p>}
      </Section>

      <Section title={`Lampiran${card.files.length ? ` (${card.files.length})` : ''}`}>
        <Attachments files={card.files} card={card} canEdit={canEdit} meId={me.id} leader={leader} targetId={card.id} />
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-2 border-y py-2">
        <Cheers target="card" id={card.id} cheers={card.cheers} disabled={!card.allowed.comment} />
        <Popover>
          <PopoverTrigger asChild><Button variant="ghost" size="sm" className="text-muted-foreground"><Eye />Dilihat oleh {card.seenBy.length}</Button></PopoverTrigger>
          <PopoverContent align="end" className="w-64">
            <ul className="max-h-60 space-y-1.5 overflow-y-auto text-sm">{card.seenBy.map(seen => <li key={seen.id} className="flex justify-between gap-2"><span className="truncate">{seen.fullName}</span><span className="shrink-0 text-xs text-muted-foreground">{relativeTime(seen.at)}</span></li>)}</ul>
          </PopoverContent>
        </Popover>
      </div>

      <Section title={`Komentar${comments.length ? ` (${card.comments})` : ''}`}>
        <Comments path={commentsKey(card.id)} comments={comments} people={people} canComment={card.allowed.comment} focus={focusComment} />
      </Section>
    </div>
    <MoveDialog card={card} me={me} open={moving} onOpenChange={setMoving} />
    <CopyDialog card={card} me={me} open={copying} onOpenChange={setCopying} onCopied={onOpen} />
    <RepeatDialog card={card} board={board} me={me} open={repeating} onOpenChange={setRepeating} />
    <ItemAccessDialog type="card" id={card.id} open={access} onOpenChange={setAccess} />
    <SensitiveDialog open={secretAsk} onOpenChange={setSecretAsk}
      title={card.secret ? 'Jadikan tugas ini publik?' : 'Rahasiakan tugas ini?'}
      effect={card.secret
        ? `Tugas ini akan terlihat oleh semua anggota ${card.roomName}.`
        : `Tugas ini hanya akan terlihat oleh ${card.members.length} anggotanya dan Administrator.`}
      action={card.secret ? 'Jadikan publik' : 'Rahasiakan tugas'}
      onConfirm={async () => { if (await act(path, 'PATCH', { secret: !card.secret })) toast.success(card.secret ? 'Tugas kini publik.' : 'Tugas dirahasiakan.'); setSecretAsk(false) }} />
  </>)
}
