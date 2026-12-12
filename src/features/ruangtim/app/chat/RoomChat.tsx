/** @jsxImportSource react */
// A room's Chat Grup tab: the conversation, and beside it (wide screens) the room's people with who is online.
import { MessageSquare } from 'lucide-react'
import { EmptyState } from '@/ui/page'
import { cn } from '@/ui/utils'
import type { Me, Room } from '../../contract'
import { useOnline } from '../live'
import { PersonAvatar } from '../people'
import { RoomWorkspace } from '../RoomWorkspace'
import { ChatView } from './ChatView'

function People({ room, me }: { room: Room; me: Me }) {
  const online = useOnline()
  const sorted = [...room.members].sort((a, b) => Number(online.has(b.id) || b.id === me.id) - Number(online.has(a.id) || a.id === me.id))
  return <aside className="hidden w-60 shrink-0 overflow-y-auto border-l p-3 lg:block" aria-label="Anggota ruang">
    <p className="mb-2 text-xs font-medium text-muted-foreground">Anggota ({room.members.length})</p>
    <ul className="space-y-1.5">{sorted.map(member => {
      const here = online.has(member.id) || member.id === me.id
      return <li key={member.id} className="flex items-center gap-2 text-sm">
        <span className="relative">
          <PersonAvatar id={member.id} name={member.fullName} className="size-7" />
          <span className={cn('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background', here ? 'bg-emerald-500' : 'bg-muted-foreground/40')} aria-label={here ? 'Online' : 'Offline'} />
        </span>
        <span className={cn('truncate', !here && 'text-muted-foreground')}>{member.fullName}</span>
      </li>
    })}</ul>
  </aside>
}

function Chat({ room, me }: { room: Room; me: Me }) {
  if (!room.conversationId || !room.features.includes('chat')) return <EmptyState icon={MessageSquare} title="Chat Grup tidak aktif di ruang ini" description="Pengelola ruang bisa menyalakannya di Pengaturan ruang." />
  // Sized so the composer stays on screen under the top bar, the room header, and (phones) the bottom navigation.
  return <div className="flex h-[calc(100dvh-17rem)] min-h-80 overflow-hidden rounded-lg border bg-background md:h-[calc(100dvh-15rem)]">
    <div className="min-w-0 flex-1"><ChatView conversationId={room.conversationId} me={me} title={<p className="truncate text-sm text-muted-foreground">{room.members.length} anggota</p>} /></div>
    {room.members.length > 1 && <People room={room} me={me} />}
  </div>
}

export default function RoomChat() {
  return <RoomWorkspace wide>{(room, me) => <Chat room={room} me={me} />}</RoomWorkspace>
}
