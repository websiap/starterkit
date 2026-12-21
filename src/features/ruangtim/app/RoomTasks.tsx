/** @jsxImportSource react */
// A room's Tugas tab: the board in four views (the view and the open card are in the URL), the filter, the archives,
// and the card sheet beside the board.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigation, useSearchParams } from 'react-router-dom'
import { Archive, CalendarDays, Columns3, Filter, LayoutList, Table2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState } from '@/ui/page'
import { can } from '../access'
import type { Me, Room } from '../contract'
import { TEMPLATES, type TemplateId } from '../contract-tasks'
import { ArchiveDialog, FilterDialog, filterCount, matches, NewList, NO_FILTER, type BoardFilter } from './board/BoardTools'
import { CalendarView, KanbanView, ListView, TableView, type ViewProps } from './board/BoardViews'
import { RoomWorkspace } from './RoomWorkspace'
import RoomChat from './chat/RoomChat'
import { act, roomKey, useBoard } from './tasks'
import { CardLoading } from './CardLoading'
import { PendingRow, useCreations } from './Creates'
import { useContinuity, useIntent } from './continuity'
import { recalledBoard, rememberBoard } from './navigation'
import { loadCardSheet, warmCard } from './warm'

// Keep the rich editor out of the shell; intent and explicit opens share this chunk.
const CardSheet = lazy(loadCardSheet)

const VIEWS = {
  kanban: { label: 'Papan', icon: Columns3, view: KanbanView },
  list: { label: 'Daftar', icon: LayoutList, view: ListView },
  tabel: { label: 'Tabel', icon: Table2, view: TableView },
  kalender: { label: 'Kalender', icon: CalendarDays, view: CalendarView },
} as const
type ViewId = keyof typeof VIEWS

/** The card sheet from `?kartu=`, with ↑/↓ over `order` (the cards of the open card's list, as shown). */
export function useCardParam() {
  const [current, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const { location: pending } = useNavigation()
  // Keep the session loader running; render this page's requested sheet/view while it revalidates.
  const destination = pending?.pathname === pathname.replace(/\/chat$/, '/tugas') ? pending : undefined
  const params = useMemo(() => destination ? new URLSearchParams(destination.search) : current, [destination, current])
  const navigate = useNavigate()
  const [intent, setIntent] = useState<number | null>()
  const cardId = intent === undefined ? Number(params.get('kartu')) || null : intent
  useEffect(() => { if (!pending) setIntent(undefined) }, [pending, current])
  useEffect(() => { if (cardId) warmCard(cardId, true) }, [cardId])
  const open = useCallback((id: number, roomId?: number, currentRoom?: number) => {
    warmCard(id, true)
    if (roomId !== undefined && currentRoom !== undefined && roomId !== currentRoom) { navigate(`/app/ruang/${roomId}/tugas?kartu=${id}`); return }
    setIntent(id)
    const next = new URLSearchParams(params)
    next.set('kartu', String(id))
    if (destination && destination.pathname !== pathname) navigate({ pathname: destination.pathname, search: next.toString() })
    else setParams(next)
  }, [destination, navigate, params, pathname, setParams])
  const close = useCallback(() => {
    setIntent(null)
    const next = new URLSearchParams(params)
    next.delete('kartu')
    if (destination && destination.pathname !== pathname) navigate({ pathname: destination.pathname, search: next.toString() })
    else setParams(next)
  }, [destination, navigate, params, pathname, setParams])
  return { cardId, open, close, params, setParams }
}

function EmptyBoard({ room, canManage }: { room: Room; canManage: boolean }) {
  const [applying, setApplying] = useState<TemplateId | null>(null)
  if (!canManage) return <EmptyState icon={Columns3} title="Belum ada list" description="Minta pengelola ruang ini membuat list, misalnya Antrean, Dikerjakan, Selesai." />
  const choices = (Object.keys(TEMPLATES) as TemplateId[]).filter(id => id !== 'blank')
  return <div className="space-y-4">
    <div className="space-y-1"><h2 className="text-lg font-semibold">Mulai papan tugas</h2><p className="text-sm text-muted-foreground">Pilih alur yang paling mirip. List bisa diubah kapan saja.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{choices.map(id => <Card key={id}><CardContent className="flex h-full flex-col gap-3">
      <div className="flex-1 space-y-1">
        <p className="font-medium">{TEMPLATES[id].label}</p>
        <p className="text-sm text-muted-foreground">{TEMPLATES[id].lists.map(([name]) => name).join(' → ')}</p>
      </div>
      <Button variant="outline" disabled={applying !== null} onClick={async () => {
        if (applying) return
        setApplying(id)
        await act(`${roomKey(room.id)}/template`, 'POST', { template: id }, 'Papan siap.')
        setApplying(null)
      }}>{applying === id ? 'Menyiapkan…' : 'Pakai'}</Button>
    </CardContent></Card>)}</div>
    {!applying && <NewList roomId={room.id} />}
  </div>
}

function Tasks({ room, me }: { room: Room; me: Me }) {
  const { data: board } = useBoard(room.id)
  const pendingLists = useCreations('list', room.id, board?.lists ?? [])
  const { cardId, open, close, params } = useCardParam()
  const requested = params.get('view') as ViewId | null
  const remembered = recalledBoard(room.id)
  const navigate = useNavigate()
  const [initialView] = useState<ViewId>(() => remembered?.view && Object.hasOwn(VIEWS, remembered.view) ? remembered.view as ViewId : window.matchMedia('(max-width: 767px)').matches ? 'list' : 'kanban')
  const view = requested && Object.hasOwn(VIEWS, requested) ? requested : initialView
  const [filter, setFilter] = useState<BoardFilter>(() => recalledBoard(room.id)?.filter ?? NO_FILTER)
  const root = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const previousCard = useRef<number | null>(null)
  const resolveIntent = useCallback((target: Element) => {
    const card = target.closest<HTMLElement>('[data-card-id]')
    const id = Number(card?.dataset.cardId)
    if (id > 0 && root.current?.contains(card)) return () => warmCard(id)
  }, [])
  useIntent(root, resolveIntent, !!board)
  useContinuity(root, `room-${room.id}-${view}`, !!board)
  useEffect(() => { rememberBoard(room.id, { filter, view }) }, [room.id, filter, view])
  useLayoutEffect(() => {
    if (cardId && !previousCard.current) origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!cardId && previousCard.current) {
      const target = origin.current?.isConnected && origin.current.matches('[data-card-id]') ? origin.current : root.current?.querySelector<HTMLElement>(`[data-card-id="${previousCard.current}"]:not(tr)`)
      target?.focus({ preventScroll: true })
      origin.current = null
    }
    previousCard.current = cardId
  }, [cardId])
  const [filtering, setFiltering] = useState(false)
  const [archive, setArchive] = useState<'cards' | 'lists' | null>(null)
  const timeZone = me.company.timeZone
  const people = useMemo(() => new Map(room.members.map(member => [member.id, member.fullName])), [room.members])
  const labels = useMemo(() => new Map((board?.labels ?? []).map(label => [label.id, label])), [board?.labels])
  const cards = useMemo(() => (board?.cards ?? []).filter(card => matches(card, filter, timeZone)), [board?.cards, filter, timeZone])
  const neighbours = useMemo(() => {
    const current = cards.find(card => card.id === cardId)
    if (!current) return undefined
    const inList = cards.filter(card => card.listId === current.listId)
    const at = inList.indexOf(current)
    return { previous: inList[at - 1]?.id ?? null, next: inList[at + 1]?.id ?? null }
  }, [cards, cardId])

  const summary = board?.cards.find(card => card.id === cardId)
  const sheet = cardId && <Suspense fallback={<CardLoading summary={summary} onClose={close} neighbours={neighbours} onOpen={id => open(id)} />}>
    <CardSheet key={cardId} cardId={cardId} summary={summary} me={me} onClose={close} neighbours={neighbours} onOpen={(id, roomId) => open(id, roomId, room.id)} />
  </Suspense>
  if (!board) return <><div className="h-40" role="status" aria-label="Memuat" />{sheet}</>
  const manageLists = !room.archived && can(room.myRole, 'list.manage')
  const setView = (next: string) => {
    const copy = new URLSearchParams(params)
    copy.set('view', next)
    navigate({ pathname: `/app/ruang/${room.id}/tugas`, search: copy.toString() })
  }
  const count = filterCount(filter)
  const props: ViewProps = {
    roomId: room.id, board, cards, meId: me.id, role: room.myRole, people, labels, timeZone, selected: cardId, onOpen: id => open(id), readOnly: room.archived,
  }
  const View = VIEWS[view].view

  return <div ref={root} className={cardId ? 'md:pr-[min(640px,50vw)] xl:pr-[640px]' : ''}>
    {pendingLists.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{pendingLists.map(row =>
      <PendingRow key={row.clientId} row={row} className="w-72 max-w-full" />)}</div>}
    {board.lists.length === 0
      ? pendingLists.some(row => row.status !== 'failed') ? <NewList roomId={room.id} /> : <EmptyBoard room={room} canManage={manageLists} />
      : <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={view} onValueChange={setView}>
            <TabsList>{(Object.keys(VIEWS) as ViewId[]).map(id => {
              const Icon = VIEWS[id].icon
              return <TabsTrigger key={id} value={id} aria-label={VIEWS[id].label}><Icon /><span className="hidden sm:inline">{VIEWS[id].label}</span></TabsTrigger>
            })}</TabsList>
          </Tabs>
          <Button aria-label="Filter" variant={count ? 'secondary' : 'ghost'} size="sm" onClick={() => setFiltering(true)}><Filter /><span className="hidden sm:inline">Filter</span>{count ? ` (${count})` : ''}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button aria-label="Arsip" variant="ghost" size="sm"><Archive /><span className="hidden sm:inline">Arsip</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setArchive('cards')}>Arsip tugas</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setArchive('lists')}>Arsip list</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {count > 0 && <span className="text-sm text-muted-foreground">{cards.length} dari {board.cards.length} tugas</span>}
          {/* Hidden while the sheet is open: the narrowed toolbar would wrap it onto a new line and push the board down. */}
          {manageLists && !cardId && <NewList roomId={room.id} className="ml-auto" />}
        </div>
        <View {...props} />
      </div>}
    <FilterDialog open={filtering} onOpenChange={setFiltering} value={filter} onApply={setFilter} labels={board.labels} people={room.members} />
    <ArchiveDialog roomId={room.id} kind={archive ?? 'cards'} open={archive !== null} onOpenChange={next => { if (!next) setArchive(null) }}
      canRestoreLists={manageLists} timeZone={timeZone} onOpenCard={id => open(id)} />
    {sheet}
  </div>
}

// Both routes use the same component so a draft started during revalidation survives the URL commit.
export default function RoomWork() {
  const { pathname } = useLocation()
  const { location: pending } = useNavigation()
  return <RoomWorkspace wide>{(room, me) => {
    const base = `/app/ruang/${room.id}`
    const destination = pending?.pathname === `${base}/chat` || pending?.pathname === `${base}/tugas` ? pending.pathname : pathname
    return destination.endsWith('/chat') ? <RoomChat key={room.id} room={room} me={me} /> : <Tasks key={room.id} room={room} me={me} />
  }}</RoomWorkspace>
}
