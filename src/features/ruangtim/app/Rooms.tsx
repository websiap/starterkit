/** @jsxImportSource react */
// Semua ruang: HQ, teams, and projects I can open. Creating rooms, search, and sorting come in phase 1.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutGrid, Plus, Star } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { ROOM_KIND_LABELS, type RoomKind } from '../contract'
import { useMe } from './me'

type Filter = 'all' | RoomKind | 'archived'

export default function Rooms() {
  const { data: me } = useMe()
  const [filter, setFilter] = useState<Filter>('all')
  if (!me) return null
  const rooms = me.rooms.filter(room => filter === 'archived' ? room.archived : !room.archived && (filter === 'all' || room.kind === filter))
  return <div className="space-y-6">
    <PageHeader title="Semua ruang" description="Ruang tempat tim bekerja: tugas, chat, pengumuman, dan dokumen."
      actions={<Button disabled title="Segera hadir"><Plus />Buat ruang</Button>} />
    <Tabs value={filter} onValueChange={value => setFilter(value as Filter)}>
      <TabsList>
        <TabsTrigger value="all">Semua</TabsTrigger>
        <TabsTrigger value="hq">HQ</TabsTrigger>
        <TabsTrigger value="team">Tim</TabsTrigger>
        <TabsTrigger value="project">Proyek</TabsTrigger>
        <TabsTrigger value="archived">Arsip</TabsTrigger>
      </TabsList>
    </Tabs>
    {rooms.length === 0
      ? <EmptyState icon={LayoutGrid} title="Belum ada ruang di sini" description="Ruang tim dan proyek bisa dibuat setelah fitur Tugas hadir." />
      : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rooms.map(room => <Link key={room.id} to={`/app/ruang/${room.id}`} className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
        <Card className="h-full transition-colors hover:bg-accent/40"><CardContent className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-semibold text-primary">{room.name[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-center gap-1.5 truncate font-medium">{room.name}{me.prefs.favorites.includes(room.id) && <Star className="size-3.5 fill-amber-500 text-amber-500" aria-label="Favorit" />}</p>
            <div className="flex flex-wrap gap-1"><Badge variant="secondary">{ROOM_KIND_LABELS[room.kind]}</Badge>{!room.member && <Badge variant="outline">Bukan anggota</Badge>}</div>
          </div>
        </CardContent></Card>
      </Link>)}</div>}
  </div>
}
