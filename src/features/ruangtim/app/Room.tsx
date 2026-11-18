/** @jsxImportSource react */
// One room's header and feature tabs (SPEC "Room workspace"). The features themselves come with their phases; the
// welcome card greets a person who just joined.
import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CircleCheckBig, FileText, LayoutDashboard, Megaphone, MessageSquare, MessagesSquare, Star, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { EmptyState } from '@/ui/page'
import { ROLE_LABELS } from '../access'
import { ROOM_KIND_LABELS, type Feature, type Room as RoomData } from '../contract'
import { Tip } from './feedback'
import { useMe, usePrefs } from './me'
import { PersonAvatar } from './people'

const FEATURE_TABS: Record<Feature, { label: string; icon: typeof Star }> = {
  summary: { label: 'Ringkasan', icon: LayoutDashboard },
  tasks: { label: 'Tugas', icon: CircleCheckBig },
  chat: { label: 'Chat Grup', icon: MessageSquare },
  posts: { label: 'Pengumuman', icon: Megaphone },
  events: { label: 'Jadwal', icon: CalendarDays },
  checkins: { label: 'Pertanyaan', icon: MessagesSquare },
  docs: { label: 'Dokumen & File', icon: FileText },
}

export default function Room() {
  const roomId = Number(useParams().roomId)
  const { data: me } = useMe()
  const { data: room, error } = useQuery<RoomData>({ queryKey: [`/api/ruangtim/rooms/${roomId}`] })
  const save = usePrefs()
  // Remember the room for "Terakhir dibuka" in the sidebar.
  useEffect(() => { if (room) void save({ opened: room.id }).catch(() => {}) }, [room?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!room || !me) return null
  const favorite = me.prefs.favorites.includes(room.id)
  async function toggleFavorite() {
    try { await save({ favorite: { roomId: room!.id, on: !favorite } }) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
  }
  return <div className="space-y-6">
    <Tip id="welcome" title={`Selamat datang di ${me.company.name}!`} action="Mengerti">
      <ol className="list-decimal space-y-1 pl-5">
        <li>Kerjakan di Tugas, bukan di chat: semua orang tahu siapa mengerjakan apa.</li>
        <li>Tanya di komentar tempat pekerjaannya, supaya jawabannya tidak tenggelam.</li>
        <li>Beri 👍 sebagai tanda sudah membaca.</li>
      </ol>
    </Tip>
    <header className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{room.name}</h1>
        <Button variant="ghost" size="icon" className="size-8" aria-pressed={favorite} aria-label={favorite ? 'Hapus dari favorit' : 'Jadikan favorit'} onClick={() => void toggleFavorite()}>
          <Star className={favorite ? 'fill-amber-500 text-amber-500' : ''} />
        </Button>
        <Badge variant="secondary">{ROOM_KIND_LABELS[room.kind]}</Badge>
        {room.archived && <Badge variant="outline">Diarsipkan</Badge>}
      </div>
      {room.description && <p className="text-sm text-muted-foreground">{room.description}</p>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="flex -space-x-2">{room.members.slice(0, 8).map(member => <PersonAvatar key={member.id} id={member.id} name={member.fullName} className="ring-2 ring-background" />)}</div>
        <span className="text-muted-foreground">{room.members.length} anggota · Peranmu: {ROLE_LABELS[room.myRole]}</span>
      </div>
    </header>
    <nav aria-label="Fitur ruang" className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {room.features.map(feature => {
        const tab = FEATURE_TABS[feature]
        return <span key={feature} className="flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground first:border-primary first:text-foreground">
          <tab.icon className="size-4" />{tab.label}
        </span>
      })}
    </nav>
    <EmptyState icon={Users} title="Fitur ruang segera hadir" description="Tugas, chat grup, pengumuman, jadwal, pertanyaan rutin, dan dokumen akan muncul di tab-tab di atas." />
  </div>
}
