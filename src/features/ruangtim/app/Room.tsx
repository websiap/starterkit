/** @jsxImportSource react */
// Ringkasan: one tile per enabled feature with its latest items (SPEC "Room workspace"). Tasks come with phase 1;
// the other features' tiles fill in with their phases.
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import type { Me, Room } from '../contract'
import { FEATURE_LABELS, FEATURE_PATHS } from '../contract-tasks'
import { DueBadge } from './board/CardTile'
import { FEATURE_ICONS, RoomWorkspace } from './RoomWorkspace'
import { useBoard } from './tasks'

function TasksTile({ room, me }: { room: Room; me: Me }) {
  const { data: board } = useBoard(room.id)
  const lists = new Map(board?.lists.map(list => [list.id, list.name]))
  const newest = [...(board?.cards ?? [])].sort((a, b) => b.id - a.id).slice(0, 4)
  const open = board?.cards.filter(card => card.completeType === 'todo').length ?? 0
  return <div className="space-y-2">
    <p className="text-sm text-muted-foreground">{open} tugas terbuka</p>
    {newest.length === 0 && <p className="text-sm text-muted-foreground">Belum ada tugas.</p>}
    <ul className="space-y-1.5">{newest.map(card => <li key={card.id}>
      <Link to={`/app/ruang/${room.id}/tugas?kartu=${card.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent">
        <span className="min-w-0 flex-1 truncate">{card.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{lists.get(card.listId)}</span>
        <DueBadge dueAt={card.dueAt} open={card.completeType === 'todo'} timeZone={me.company.timeZone} />
      </Link>
    </li>)}</ul>
  </div>
}

export default function Ringkasan() {
  return <RoomWorkspace>{(room, me) => <div className="grid gap-4 md:grid-cols-2">
    {room.features.filter(feature => feature !== 'summary').map(feature => {
      const Icon = FEATURE_ICONS[feature]
      const to = `/app/ruang/${room.id}${FEATURE_PATHS[feature]}`
      return <Card key={feature} className="gap-3">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base"><Icon className="size-4 text-muted-foreground" />{FEATURE_LABELS[feature]}</CardTitle>
          <Button asChild variant="ghost" size="sm"><Link to={to}>Buka<ArrowRight /></Link></Button>
        </CardHeader>
        <CardContent>{feature === 'tasks' ? <TasksTile room={room} me={me} /> : <p className="text-sm text-muted-foreground">Segera hadir.</p>}</CardContent>
      </Card>
    })}
  </div>}</RoomWorkspace>
}
