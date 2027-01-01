/** @jsxImportSource react */
// The four views of a room's tasks (SPEC "Tugas"): Kanban (drag cards and lists), List (grouped, with a status menu
// per row, so phones never need drag and drop), Tabel (sortable), and Kalender (month or week by due date; drag a card
// to another day). All of them open a card's sheet on click.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { arrayMove, horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, GripVertical, MoveRight } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { NativeSelect } from '@/ui/components/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { cn } from '@/ui/utils'
import { can, type CompanyRole } from '../../access'
import type { Board, BoardList, CardSummary, Label } from '../../contract-tasks'
import { addDays, dayKey, fromInputValue, toInputValue, weekday } from '../format'
import { act, changeFields, moveCard } from '../tasks'
import { PendingRow, useCreations } from '../Creates'
import { Avatars, CardMeta, CardTile, DueBadge, LabelChip, type People } from './CardTile'
import { ListMenu, QuickAdd, StatusIcon, stageOf } from './BoardTools'

export type ViewProps = {
  roomId: number
  board: Board
  /** The cards that pass the filter, in board order. */
  cards: CardSummary[]
  meId: number
  role: CompanyRole
  people: People
  labels: Map<number, Label>
  timeZone: string
  selected: number | null
  onOpen: (id: number) => void
  readOnly: boolean
}

/** Whether I may move `card` between lists (members: only cards they are on or made). */
export const canMoveCard = (role: CompanyRole, meId: number, card: CardSummary) => can(role, 'card.move', { onCard: card.members.includes(meId) || card.createdBy === meId })
/** Whether I may edit `card` (dates in the calendar). */
export const canEditCard = (role: CompanyRole, meId: number, card: CardSummary) => can(role, 'item.edit', { own: card.members.includes(meId) || card.createdBy === meId })

/** The index in the full list (filters ignored) for a card dropped after `previous` (null: at the top). */
function serverIndex(board: Board, cardId: number, listId: number, previous: number | null, next: number | null) {
  const full = board.cards.filter(c => c.listId === listId && c.id !== cardId).map(c => c.id)
  if (previous !== null) return full.indexOf(previous) + 1
  if (next !== null) return Math.max(0, full.indexOf(next))
  return full.length
}

// ---- Kanban ----

/** What screen readers hear while dragging, in Indonesian. */
const DND_TEXT = {
  screenReaderInstructions: { draggable: 'Tekan spasi untuk mengangkat. Pindahkan dengan tombol panah, tekan spasi lagi untuk meletakkan, atau Escape untuk batal.' },
  announcements: {
    onDragStart: () => 'Diangkat.',
    onDragOver: ({ over }: { over: { id: string | number } | null }) => over ? 'Berpindah posisi.' : 'Di luar area.',
    onDragEnd: ({ over }: { over: { id: string | number } | null }) => over ? 'Diletakkan.' : 'Dibatalkan.',
    onDragCancel: () => 'Dibatalkan.',
  },
}

const cardDnd = (id: number) => `card-${id}`
const listDnd = (id: number) => `list-${id}`
const parseDnd = (id: string | number) => { const [type, value] = String(id).split('-'); return { type: type as 'card' | 'list', id: Number(value) } }

function SortableCard({ card, disabled, children }: { card: CardSummary; disabled: boolean; children: (props: { ref: (node: HTMLElement | null) => void; style: React.CSSProperties; dragging: boolean; attributes: object; listeners: object | undefined }) => ReactNode }) {
  const { setNodeRef, transform, transition, isDragging, attributes, listeners } = useSortable({ id: cardDnd(card.id), disabled, data: { type: 'card' }, transition: { duration: 180, easing: 'ease-out' } })
  return children({ ref: setNodeRef, style: { transform: CSS.Translate.toString(transform), transition }, dragging: isDragging, attributes, listeners })
}

function Column({ list, cardIds, disabled, children, header }: { list: BoardList; cardIds: string[]; disabled: boolean; children: ReactNode; header: (handle: ReactNode) => ReactNode }) {
  const { setNodeRef, transform, transition, isDragging, attributes, listeners } = useSortable({ id: listDnd(list.id), disabled, data: { type: 'list' } })
  const handle = disabled ? null : <button type="button" {...attributes} {...listeners} aria-label={`Pindahkan list ${list.name}`} className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-accent active:cursor-grabbing"><GripVertical className="size-4" /></button>
  return <section ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} aria-label={list.name}
    className={cn('flex max-h-[calc(100dvh-15rem)] w-72 shrink-0 flex-col rounded-xl bg-muted/60 md:max-h-[calc(100dvh-14rem)]', isDragging && 'opacity-50')}>
    {header(handle)}
    <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
      <div data-continuity-key={`list-${list.id}`} className="flex min-h-12 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">{children}</div>
    </SortableContext>
  </section>
}

function NewCards({ listId, board }: { listId: number; board: Board }) {
  const pending = useCreations('card', listId, board.cards)
  return pending.map(row => <PendingRow key={row.clientId} row={row} />)
}

export function KanbanView({ board, cards, meId, role, people, labels, timeZone, selected, onOpen, readOnly }: ViewProps) {
  const grouped = useMemo(() => Object.fromEntries(board.lists.map(list => [list.id, cards.filter(card => card.listId === list.id).map(card => card.id)])) as Record<number, number[]>, [board.lists, cards])
  const [columns, setColumns] = useState(grouped)
  const [order, setOrder] = useState(() => board.lists.map(list => list.id))
  const [active, setActive] = useState<{ type: 'card' | 'list'; id: number } | null>(null)
  useEffect(() => { if (!active) setColumns(grouped) }, [grouped, active])
  useEffect(() => { setOrder(board.lists.map(list => list.id)) }, [board.lists])
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const byId = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards])
  const listsById = new Map(board.lists.map(list => [list.id, list]))
  const manageLists = !readOnly && can(role, 'list.manage')

  const containerOf = (dndId: string | number): number | null => {
    const { type, id } = parseDnd(dndId)
    if (type === 'list') return id
    const entry = Object.entries(columns).find(([, ids]) => ids.includes(id))
    return entry ? Number(entry[0]) : null
  }

  function onDragStart(event: DragStartEvent) { setActive(parseDnd(event.active.id)) }

  function onDragOver({ active: dragged, over }: DragOverEvent) {
    if (!over || parseDnd(dragged.id).type !== 'card') return
    const from = containerOf(dragged.id)
    const to = containerOf(over.id)
    if (from === null || to === null || from === to) return
    const cardId = parseDnd(dragged.id).id
    setColumns(current => {
      const target = current[to]!.filter(id => id !== cardId)
      const overItem = parseDnd(over.id)
      const at = overItem.type === 'card' ? Math.max(0, target.indexOf(overItem.id)) : target.length
      return { ...current, [from]: current[from]!.filter(id => id !== cardId), [to]: [...target.slice(0, at), cardId, ...target.slice(at)] }
    })
  }

  function onDragEnd({ active: dragged, over }: DragEndEvent) {
    const item = parseDnd(dragged.id)
    setActive(null)
    if (!over) { setColumns(grouped); return }
    if (item.type === 'list') {
      const to = containerOf(over.id)
      if (to === null || to === item.id) return
      const next = arrayMove(order, order.indexOf(item.id), order.indexOf(to))
      setOrder(next)
      void act(`/api/ruangtim/lists/${item.id}`, 'PATCH', { index: next.indexOf(item.id) }).then(ok => {
        if (!ok) setOrder(current => current === next ? order : current)
      })
      return
    }
    const listId = containerOf(dragged.id)
    if (listId === null) return
    let ids = columns[listId]!
    const overItem = parseDnd(over.id)
    if (overItem.type === 'card' && overItem.id !== item.id && ids.includes(overItem.id)) ids = arrayMove(ids, ids.indexOf(item.id), ids.indexOf(overItem.id))
    setColumns({ ...columns, [listId]: ids })
    const at = ids.indexOf(item.id)
    const card = byId.get(item.id)
    if (!card || at < 0 || !grouped[listId] || (card.listId === listId && grouped[listId].indexOf(item.id) === at)) return
    moveCard(board, item.id, listId, serverIndex(board, item.id, listId, ids[at - 1] ?? null, ids[at + 1] ?? null))
  }

  const dragged = active?.type === 'card' ? byId.get(active.id) : null
  return <DndContext accessibility={DND_TEXT} sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setActive(null); setColumns(grouped) }}>
    <div data-continuity-key="board" className="-mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0">
      <SortableContext items={order.map(listDnd)} strategy={horizontalListSortingStrategy}>
        {order.map(listId => listsById.get(listId)).filter((list): list is BoardList => !!list).map(list => {
          const ids = (active ? columns : grouped)[list.id] ?? []
          return <Column key={list.id} list={list} cardIds={ids.map(cardDnd)} disabled={!manageLists}
            header={handle => <header className="flex items-center gap-1.5 px-3 pt-2.5 pb-2">
              {handle}
              <StatusIcon stage={stageOf(list, board.lists)} />
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{list.name}</h3>
              <span className="text-xs text-muted-foreground">{ids.length}</span>
              {manageLists && <ListMenu list={list} cardCount={board.cards.filter(card => card.listId === list.id).length} />}
            </header>}>
            {ids.map(id => byId.get(id)).filter((card): card is CardSummary => !!card).map(card =>
              <SortableCard key={card.id} card={card} disabled={readOnly || !canMoveCard(role, meId, card)}>
                {({ ref, style, dragging, attributes, listeners }) => <CardTile ref={ref} style={style} {...attributes} {...listeners} card={card} labels={labels} people={people} timeZone={timeZone}
                  selected={selected === card.id} dragging={dragging} role="button" tabIndex={0} aria-label={card.name}
                  onClick={() => onOpen(card.id)} onKeyDown={event => { if (event.key === 'Enter') onOpen(card.id) }} />}
              </SortableCard>)}
            <NewCards listId={list.id} board={board} />
            {!readOnly && <QuickAdd listId={list.id} />}
          </Column>
        })}
      </SortableContext>
    </div>
    <DragOverlay dropAnimation={window.matchMedia('(prefers-reduced-motion: reduce)').matches ? null : { duration: 180, easing: 'ease-out' }}>
      {dragged ? <CardTile card={dragged} labels={labels} people={people} timeZone={timeZone} className="w-68 rotate-2 shadow-lg" /> : null}
    </DragOverlay>
  </DndContext>
}

// ---- List ----

/** "Pindah ke…": every list of the board, for moving without drag and drop. */
export function StatusMenu({ board, card, trigger }: { board: Board; card: CardSummary; trigger: ReactNode }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuLabel>Pindah ke</DropdownMenuLabel>
      {board.lists.map(list => {
        return <DropdownMenuItem key={list.id} disabled={list.id === card.listId} onSelect={() => moveCard(board, card.id, list.id, null)}>
          <StatusIcon stage={stageOf(list, board.lists)} />{list.name}
        </DropdownMenuItem>
      })}
    </DropdownMenuContent>
  </DropdownMenu>
}

export function ListView({ board, cards, meId, role, people, labels, timeZone, selected, onOpen, readOnly }: ViewProps) {
  const manageLists = !readOnly && can(role, 'list.manage')
  return <div className="space-y-6">{board.lists.map(list => {
    const inList = cards.filter(card => card.listId === list.id)
    return <section key={list.id} aria-label={list.name} className="space-y-1">
      <header className="flex items-center gap-2 border-b pb-1.5">
        <StatusIcon stage={stageOf(list, board.lists)} />
        <h3 className="flex-1 text-sm font-semibold">{list.name} <span className="font-normal text-muted-foreground">({inList.length})</span></h3>
        {manageLists && <ListMenu list={list} cardCount={board.cards.filter(card => card.listId === list.id).length} />}
      </header>
      <ul className="divide-y">{inList.map(card => <li key={card.id} className={cn('flex items-center gap-2 py-1', selected === card.id && 'bg-accent/50')}>
        <button type="button" data-card-id={card.id} className="min-w-0 flex-1 space-y-1 rounded px-1 py-1 text-left hover:bg-accent/50" onClick={() => onOpen(card.id)}>
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={cn('text-sm font-medium', card.completeType === 'done' && 'text-muted-foreground line-through')}>{card.name}</span>
            {card.labels.map(id => labels.get(id)).filter((label): label is Label => !!label).map(label => <LabelChip key={label.id} label={label} />)}
          </span>
          <CardMeta card={card} people={people} timeZone={timeZone} />
        </button>
        {!readOnly && canMoveCard(role, meId, card) && <StatusMenu board={board} card={card}
          trigger={<Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Pindahkan ${card.name}`}><MoveRight /></Button>} />}
      </li>)}</ul>
      <NewCards listId={list.id} board={board} />
      {!readOnly && <QuickAdd listId={list.id} />}
    </section>
  })}</div>
}

// ---- Tabel ----

type SortKey = 'name' | 'list' | 'due' | 'checklist'

export function TableView({ board, cards, people, labels, timeZone, selected, onOpen }: ViewProps) {
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'list', descending: false })
  const listIndex = new Map(board.lists.map((list, index) => [list.id, index]))
  const value = (card: CardSummary): string | number => sort.key === 'name' ? card.name.toLowerCase()
    : sort.key === 'list' ? listIndex.get(card.listId)! * 1e9 + card.position
      : sort.key === 'due' ? card.dueAt ?? Number.MAX_SAFE_INTEGER
        : card.checklist.total ? card.checklist.completed / card.checklist.total : -1
  const sorted = [...cards].sort((a, b) => { const x = value(a); const y = value(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.descending ? -1 : 1) })
  const header = (key: SortKey, label: string) => <TableHead aria-sort={sort.key === key ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
    <button type="button" className="flex items-center gap-1 font-medium" onClick={() => setSort(current => ({ key, descending: current.key === key && !current.descending }))}>
      {label}{sort.key === key && (sort.descending ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />)}
    </button>
  </TableHead>
  const lists = new Map(board.lists.map(list => [list.id, list.name]))
  return <div data-continuity-key="table" className="space-y-3">
    <div className="flex items-center gap-2 sm:hidden">
      <label className="sr-only" htmlFor="board-table-sort">Urutkan berdasarkan</label>
      <NativeSelect id="board-table-sort" value={sort.key} onChange={event => setSort(current => ({ ...current, key: event.target.value as SortKey }))}>
        <option value="list">Status</option>
        <option value="name">Nama</option>
        <option value="due">Tenggat</option>
        <option value="checklist">Ceklis</option>
      </NativeSelect>
      <Button type="button" variant="outline" size="icon" className="shrink-0"
        aria-label={sort.descending ? 'Urut naik (saat ini turun)' : 'Urut turun (saat ini naik)'}
        onClick={() => setSort(current => ({ ...current, descending: !current.descending }))}>
        {sort.descending ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
      </Button>
    </div>
    <div className="rounded-lg border">
      <ul role="list" className="divide-y sm:hidden">{sorted.map(card => {
        const cardLabels = card.labels.map(id => labels.get(id)).filter((label): label is Label => !!label)
        return <li key={card.id} data-card-id={card.id} data-state={selected === card.id ? 'selected' : undefined}
          className={cn('cursor-pointer space-y-2 p-3.5 hover:bg-muted/30', selected === card.id && 'bg-accent/50')}
          onClick={() => onOpen(card.id)}>
          <button type="button" data-card-id={card.id} className="block w-full text-left text-sm leading-snug font-medium break-words hover:underline"
            onClick={event => { event.stopPropagation(); onOpen(card.id) }}>{card.name}</button>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{lists.get(card.listId)}</Badge>
            <DueBadge dueAt={card.dueAt} open={card.completeType === 'todo'} timeZone={timeZone} />
          </div>
          {cardLabels.length > 0 && <div className="flex flex-wrap gap-1">{cardLabels.map(label => <LabelChip key={label.id} label={label} />)}</div>}
          {(card.members.length > 0 || card.checklist.total > 0) && <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{card.checklist.total ? `Ceklis ${card.checklist.completed}/${card.checklist.total}` : ''}</span>
            <Avatars ids={card.members} people={people} />
          </div>}
        </li>
      })}</ul>
      <div className="hidden overflow-x-auto sm:block"><Table>
        <TableHeader><TableRow>{header('name', 'Nama')}{header('list', 'Status')}{header('due', 'Tenggat')}<TableHead>Anggota</TableHead><TableHead>Label</TableHead>{header('checklist', 'Ceklis')}</TableRow></TableHeader>
        <TableBody>{sorted.map(card => <TableRow key={card.id} data-card-id={card.id} data-state={selected === card.id ? 'selected' : undefined} className="cursor-pointer" onClick={() => onOpen(card.id)}>
          <TableCell className="max-w-80"><button type="button" data-card-id={card.id} className="truncate text-left font-medium">{card.name}</button></TableCell>
          <TableCell><Badge variant="outline">{lists.get(card.listId)}</Badge></TableCell>
          <TableCell><DueBadge dueAt={card.dueAt} open={card.completeType === 'todo'} timeZone={timeZone} /></TableCell>
          <TableCell><Avatars ids={card.members} people={people} /></TableCell>
          <TableCell><span className="flex flex-wrap gap-1">{card.labels.map(id => labels.get(id)).filter((label): label is Label => !!label).map(label => <LabelChip key={label.id} label={label} />)}</span></TableCell>
          <TableCell className="text-sm text-muted-foreground">{card.checklist.total ? `${card.checklist.completed}/${card.checklist.total}` : '—'}</TableCell>
        </TableRow>)}</TableBody>
      </Table></div>
      {sorted.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada tugas.</p>}
    </div>
  </div>
}

// ---- Kalender ----

const MONTH = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const DAY_NAMES = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const keyDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y!, m! - 1, d!) }

function CalendarCard({ card, disabled, onOpen, labels }: { card: CardSummary; disabled: boolean; onOpen: (id: number) => void; labels: Map<number, Label> }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: cardDnd(card.id), disabled })
  const label = card.labels.map(id => labels.get(id)).find(Boolean)
  return <button ref={setNodeRef} type="button" data-card-id={card.id} {...attributes} {...listeners} onClick={() => onOpen(card.id)}
    style={{ transform: CSS.Translate.toString(transform) }}
    className={cn('block w-full truncate rounded border-l-2 bg-card px-1.5 py-0.5 text-left text-xs shadow-xs hover:bg-accent', isDragging && 'z-10 opacity-60',
      card.completeType !== 'todo' ? 'border-l-muted-foreground text-muted-foreground line-through' : label ? 'border-l-primary' : 'border-l-primary/40')}>
    {card.name}
  </button>
}

function DayCell({ day, today, outside, children }: { day: string; today: boolean; outside: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day-${day}` })
  return <div ref={setNodeRef} className={cn('min-h-24 space-y-1 border-t border-l p-1', outside && 'bg-muted/40 text-muted-foreground', isOver && 'bg-primary/10')}>
    <p className={cn('text-xs', today && 'inline-flex size-5 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground')}>{Number(day.slice(8))}</p>
    {children}
  </div>
}

export function CalendarView({ cards, meId, role, labels, timeZone, onOpen, readOnly }: ViewProps) {
  const today = dayKey(Date.now(), timeZone)
  const [mode, setMode] = useState<'month' | 'week'>('month')
  const [anchor, setAnchor] = useState(today)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }))
  const first = mode === 'month' ? `${anchor.slice(0, 7)}-01` : anchor
  const start = addDays(first, -weekday(first))
  const days = mode === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(start, i))
    : (() => { const list: string[] = []; let day = start; do { list.push(day); day = addDays(day, 1) } while (day.slice(0, 7) <= anchor.slice(0, 7) || weekday(day) !== 0); return list })()
  const byDay = new Map<string, CardSummary[]>()
  for (const card of cards) if (card.dueAt !== null) { const key = dayKey(card.dueAt, timeZone); byDay.set(key, [...(byDay.get(key) ?? []), card]) }
  const undated = cards.filter(card => card.dueAt === null)
  const shift = (step: number) => setAnchor(current => mode === 'week' ? addDays(current, 7 * step)
    : (() => { const [y, m] = current.split('-').map(Number); const date = new Date(Date.UTC(y!, m! - 1 + step, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01` })())

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over) return
    const card = cards.find(c => c.id === parseDnd(active.id).id)
    const day = String(over.id).replace('day-', '')
    if (!card || (card.dueAt !== null && dayKey(card.dueAt, timeZone) === day)) return
    const time = card.dueAt === null ? '17:00' : toInputValue(card.dueAt, timeZone).slice(11)
    const dueAt = fromInputValue(`${day}T${time}`, timeZone)
    void changeFields(card, { dueAt })
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="icon" className="size-8" aria-label="Sebelumnya" onClick={() => shift(-1)}><ChevronLeft /></Button>
      <Button variant="outline" size="icon" className="size-8" aria-label="Berikutnya" onClick={() => shift(1)}><ChevronRight /></Button>
      <Button variant="outline" size="sm" onClick={() => setAnchor(today)}>Hari ini</Button>
      <h3 className="ml-1 font-semibold capitalize">{mode === 'month' ? MONTH.format(keyDate(first)) : `${Number(days[0]!.slice(8))} – ${Number(days[6]!.slice(8))} ${MONTH.format(keyDate(days[6]!))}`}</h3>
      <Tabs value={mode} onValueChange={value => setMode(value as 'month' | 'week')} className="ml-auto"><TabsList><TabsTrigger value="month">Bulan</TabsTrigger><TabsTrigger value="week">Minggu</TabsTrigger></TabsList></Tabs>
    </div>
    <DndContext accessibility={DND_TEXT} sensors={sensors} onDragEnd={onDragEnd}>
      <div data-continuity-key="calendar" className="overflow-x-auto">
        <div className="grid min-w-[640px] grid-cols-7 border-r border-b">
          {DAY_NAMES.map(name => <div key={name} className="border-t border-l bg-muted/60 px-1.5 py-1 text-xs font-medium text-muted-foreground">{name}</div>)}
          {days.map(day => <DayCell key={day} day={day} today={day === today} outside={mode === 'month' && day.slice(0, 7) !== anchor.slice(0, 7)}>
            {(byDay.get(day) ?? []).map(card => <CalendarCard key={card.id} card={card} labels={labels} onOpen={onOpen} disabled={readOnly || !canEditCard(role, meId, card)} />)}
          </DayCell>)}
        </div>
      </div>
    </DndContext>
    {undated.length > 0 && <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Tanpa tenggat ({undated.length})</summary>
      <ul className="mt-2 space-y-1">{undated.map(card => <li key={card.id}><button type="button" data-card-id={card.id} className="text-sm hover:underline" onClick={() => onOpen(card.id)}>{card.name}</button></li>)}</ul>
    </details>}
  </div>
}
