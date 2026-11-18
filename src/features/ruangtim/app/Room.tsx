/** @jsxImportSource react */
// Ringkasan: one tile per enabled feature with its latest items (SPEC "Room workspace"): the newest cards, the last
// chat message, the latest announcement, the next event, the open check-in, the newest documents.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, FileIcon, FileText } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import type { Feature, Me, Room } from '../contract'
import type { RoomOverview } from '../contract-comm'
import { FEATURE_LABELS, FEATURE_PATHS } from '../contract-tasks'
import { DueBadge } from './board/CardTile'
import { useOverview } from './comm'
import { relativeTime } from './format'
import { PostStatus } from './posts/RoomPosts'
import { askedWhen, eventHref, longDay, timeRange } from './schedule'
import { dayKey } from './format'
import { FEATURE_ICONS, RoomWorkspace } from './RoomWorkspace'

const muted = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>

function tile(feature: Feature, room: Room, me: Me, overview: RoomOverview): ReactNode {
  const base = `/app/ruang/${room.id}`
  switch (feature) {
    case 'tasks': return <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{overview.openCards} tugas terbuka</p>
      {!overview.cards.length && muted('Belum ada tugas.')}
      <ul className="space-y-1.5">{overview.cards.map(card => <li key={card.id}>
        <Link to={`${base}/tugas?kartu=${card.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent">
          <span className="min-w-0 flex-1 truncate">{card.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{card.listName}</span>
          <DueBadge dueAt={card.dueAt} open={card.completeType === 'todo'} timeZone={me.company.timeZone} />
        </Link>
      </li>)}</ul>
    </div>
    case 'chat': return overview.lastMessage
      ? <Link to={`${base}/chat`} className="block space-y-1 rounded px-1 py-0.5 hover:bg-accent">
        <p className="text-xs text-muted-foreground">{overview.lastMessage.authorName ?? 'Mantan anggota'} · {relativeTime(overview.lastMessage.at)}{overview.unreadChat ? ` · ${overview.unreadChat} belum dibaca` : ''}</p>
        <p className="line-clamp-2 text-sm">{overview.lastMessage.text}</p>
      </Link>
      : muted('Belum ada pesan.')
    case 'posts': return overview.post
      ? <Link to={`${base}/pengumuman/${overview.post.id}`} className="block space-y-1 rounded px-1 py-0.5 hover:bg-accent">
        <p className="truncate text-sm font-medium">{overview.post.title}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{overview.post.author?.fullName ?? 'Mantan anggota'} · {relativeTime(overview.post.createdAt)}<PostStatus post={overview.post} timeZone={me.company.timeZone} /></div>
      </Link>
      : muted('Belum ada pengumuman.')
    case 'docs': return overview.docs.length
      ? <ul className="space-y-1.5">{overview.docs.map(doc => <li key={`${doc.type}-${doc.id}`}>
        {doc.type === 'doc'
          ? <Link to={`${base}/dokumen/d/${doc.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent"><FileText className="size-4 text-muted-foreground" /><span className="flex-1 truncate">{doc.name}</span><span className="text-xs text-muted-foreground">{relativeTime(doc.updatedAt)}</span></Link>
          : <a href={`/api/ruangtim/files/${doc.id}`} target="_blank" rel="noopener" className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent"><FileIcon className="size-4 text-muted-foreground" /><span className="flex-1 truncate">{doc.name}</span><span className="text-xs text-muted-foreground">{relativeTime(doc.updatedAt)}</span></a>}
      </li>)}</ul>
      : muted('Belum ada dokumen.')
    case 'events': return overview.nextEvent
      ? <Link to={eventHref(room.id, overview.nextEvent.eventId, overview.nextEvent.repeating ? overview.nextEvent.start : null)} className="block space-y-1 rounded px-1 py-0.5 hover:bg-accent">
        <p className="truncate text-sm font-medium">{overview.nextEvent.title}</p>
        <p className="text-xs text-muted-foreground"><span className="capitalize">{longDay(dayKey(overview.nextEvent.start, me.company.timeZone), me.company.timeZone)}</span> · {timeRange(overview.nextEvent, me.company.timeZone)}</p>
      </Link>
      : muted('Tidak ada jadwal mendatang.')
    case 'checkins': return overview.checkin
      ? <Link to={`${base}/pertanyaan/${overview.checkin.id}`} className="block space-y-1 rounded px-1 py-0.5 hover:bg-accent">
        <p className="truncate text-sm font-medium">{overview.checkin.question}</p>
        <p className="text-xs text-muted-foreground">{askedWhen(overview.checkin)}{overview.checkin.lastRound ? ` · ${overview.checkin.lastRound.answered} dari ${overview.checkin.recipients} menjawab` : ''}{overview.checkin.pending ? ' · menunggu jawabanmu' : ''}</p>
      </Link>
      : muted('Belum ada pertanyaan rutin.')
    default: return muted('—')
  }
}

function Tiles({ room, me }: { room: Room; me: Me }) {
  const { data: overview } = useOverview(room.id)
  return <div className="grid gap-4 md:grid-cols-2">
    {room.features.filter(feature => feature !== 'summary').map(feature => {
      const Icon = FEATURE_ICONS[feature]
      const to = `/app/ruang/${room.id}${FEATURE_PATHS[feature]}`
      return <Card key={feature} className="gap-3">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base"><Icon className="size-4 text-muted-foreground" />{FEATURE_LABELS[feature]}</CardTitle>
          <Button asChild variant="ghost" size="sm"><Link to={to}>Buka<ArrowRight /></Link></Button>
        </CardHeader>
        <CardContent>{overview ? tile(feature, room, me, overview) : <div className="h-16" role="status" aria-label="Memuat" />}</CardContent>
      </Card>
    })}
  </div>
}

export default function Ringkasan() {
  return <RoomWorkspace>{(room, me) => <Tiles room={room} me={me} />}</RoomWorkspace>
}
