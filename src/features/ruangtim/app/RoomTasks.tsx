/** @jsxImportSource react */
// A room's Tugas tab: the board in four views (the view and the open card are in the URL), the filter, the archives,
// and the card sheet beside the board.
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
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
import { act, roomKey, useBoard } from './tasks'

// The sheet carries the rich text editor: loaded when a card opens.
const CardSheet = lazy(() => import('./card/CardSheet'))

const VIEWS = {
  kanban: { label: 'Papan', icon: Columns3, view: KanbanView },
  list: { label: 'Daftar', icon: LayoutList, view: ListView },
  tabel: { label: 'Tabel', icon: Table2, view: TableView },
  kalender: { label: 'Kalender', icon: CalendarDays, view: CalendarView },
} as const
type ViewId = keyof typeof VIEWS

/** The card sheet from `?kartu=`, with ↑/↓ over `order` (the cards of the open card's list, as shown). */
export function useCardParam() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const cardId = Number(params.get('kartu')) || null
  const open = useCallback((id: number, roomId?: number, currentRoom?: number) => {
    if (roomId !== undefined && currentRoom !== undefined && roomId !== currentRoom) { navigate(`/app/ruang/${roomId}/tugas?kartu=${id}`); return }
    setParams(current => { const next = new URLSearchParams(current); next.set('kartu', String(id)); return next })
  }, [navigate, setParams])
  const close = useCallback(() => setParams(current => { const next = new URLSearchParams(current); next.delete('kartu'); return next }), [setParams])
  return { cardId, open, close, params, setParams }
}

function EmptyBoard({ room, canManage }: { room: Room; canManage: boolean }) {
  if (!canManage) return <EmptyState icon={Columns3} title="Belum ada list" description="Minta pengelola ruang ini membuat list, misalnya Antrean, Dikerjakan, Selesai." />
  const choices = (Object.keys(TEMPLATES) as TemplateId[]).filter(id => id !== 'blank')
  return <div className="space-y-4">
    <div className="space-y-1"><h2 className="text-lg font-semibold">Mulai papan tugas</h2><p className="text-sm text-muted-foreground">Pilih alur yang paling mirip. List bisa diubah kapan saja.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{choices.map(id => <Card key={id}><CardContent className="flex h-full flex-col gap-3">
      <div className="flex-1 space-y-1">
        <p className="font-medium">{TEMPLATES[id].label}</p>
        <p className="text-sm text-muted-foreground">{TEMPLATES[id].lists.map(([name]) => name).join(' → ')}</p>
      </div>
      <Button variant="outline" onClick={() => void act(`${roomKey(room.id)}/template`, 'POST', { template: id }, 'Papan siap.')}>Pakai</Button>
    </CardContent></Card>)}</div>
    <NewList roomId={room.id} />
  </div>
}

function Tasks({ room, me }: { room: Room; me: Me }) {
  const { data: board } = useBoard(room.id)
  const { cardId, open, close, params, setParams } = useCardParam()
  const requested = params.get('view') as ViewId | null
  const view: ViewId = requested && requested in VIEWS ? requested : window.matchMedia('(max-width: 767px)').matches ? 'list' : 'kanban'
  const [filter, setFilter] = useState<BoardFilter>(NO_FILTER)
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

  if (!board) return <div className="h-40" role="status" aria-label="Memuat" />
  const manageLists = !room.archived && can(room.myRole, 'list.manage')
  const setView = (next: string) => setParams(current => { const copy = new URLSearchParams(current); copy.set('view', next); return copy })
  const count = filterCount(filter)
  const props: ViewProps = {
    roomId: room.id, board, cards, meId: me.id, role: room.myRole, people, labels, timeZone, selected: cardId, onOpen: id => open(id), readOnly: room.archived,
  }
  const View = VIEWS[view].view

  return <div className={cardId ? 'md:pr-[min(640px,50vw)] xl:pr-[640px]' : ''}>
    {board.lists.length === 0
      ? <EmptyBoard room={room} canManage={manageLists} />
      : <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={view} onValueChange={setView}>
            <TabsList>{(Object.keys(VIEWS) as ViewId[]).map(id => {
              const Icon = VIEWS[id].icon
              return <TabsTrigger key={id} value={id} aria-label={VIEWS[id].label}><Icon /><span className="hidden sm:inline">{VIEWS[id].label}</span></TabsTrigger>
            })}</TabsList>
          </Tabs>
          <Button variant={count ? 'secondary' : 'ghost'} size="sm" onClick={() => setFiltering(true)}><Filter /><span className="hidden sm:inline">Filter</span>{count ? ` (${count})` : ''}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><Archive /><span className="hidden sm:inline">Arsip</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setArchive('cards')}>Arsip tugas</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setArchive('lists')}>Arsip list</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {count > 0 && <span className="text-sm text-muted-foreground">{cards.length} dari {board.cards.length} tugas</span>}
          {manageLists && <NewList roomId={room.id} className="ml-auto" />}
        </div>
        <View {...props} />
      </div>}
    <FilterDialog open={filtering} onOpenChange={setFiltering} value={filter} onApply={setFilter} labels={board.labels} people={room.members} />
    <ArchiveDialog roomId={room.id} kind={archive ?? 'cards'} open={archive !== null} onOpenChange={next => { if (!next) setArchive(null) }}
      canRestoreLists={manageLists} timeZone={timeZone} onOpenCard={id => open(id)} />
    {cardId && <Suspense fallback={null}><CardSheet key={cardId} cardId={cardId} me={me} onClose={close} neighbours={neighbours} onOpen={(id, roomId) => open(id, roomId, room.id)} /></Suspense>}
  </div>
}

export default function RoomTasks() {
  return <RoomWorkspace wide>{(room, me) => <Tasks room={room} me={me} />}</RoomWorkspace>
}
