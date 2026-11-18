/** @jsxImportSource react */
// A room's Pertanyaan tab: its check-ins (active and archived) with when they are asked, how many answered the latest
// round, and a dot when one waits for my answer. The empty state offers two real examples.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, MessageCircleQuestion, Pause, Plus, Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState } from '@/ui/page'
import { cn } from '@/ui/utils'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import type { CheckinSummary } from '../../contract-schedule'
import { relativeTime } from '../format'
import { RoomWorkspace } from '../RoomWorkspace'
import { askedWhen, useCheckins } from '../schedule'
import { CheckinDialog } from './CheckinDialog'

const EXAMPLES = ['Apa yang kamu kerjakan hari ini?', 'Berapa penjualan minggu ini?']


function CheckinRow({ checkin }: { checkin: CheckinSummary }) {
  return <li>
    <Link to={`/app/ruang/${checkin.roomId}/pertanyaan/${checkin.id}`} className="flex items-start gap-3 px-3 py-3 hover:bg-accent/50">
      <span className={cn('mt-2 size-2 shrink-0 rounded-full', checkin.pending ? 'bg-primary' : 'bg-transparent')} aria-label={checkin.pending ? 'Menunggu jawabanmu' : undefined} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className={cn('flex items-center gap-1.5', checkin.pending && 'font-semibold')}>{checkin.secret && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Rahasia" />}{checkin.question}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{askedWhen(checkin)}</span>
          <span className="flex items-center gap-1"><Users className="size-3.5" />{checkin.recipients} penerima</span>
          {checkin.lastRound && <span>Terakhir {relativeTime(checkin.lastRound.opensAt)}: {checkin.lastRound.answered} dari {checkin.recipients} menjawab</span>}
        </p>
      </div>
      {checkin.paused && <Badge variant="secondary"><Pause />Dijeda</Badge>}
      {checkin.pending && <Badge>Jawab</Badge>}
    </Link>
  </li>
}

function Checkins({ room, me }: { room: Room; me: Me }) {
  const [archived, setArchived] = useState(false)
  const [creating, setCreating] = useState<{ question?: string } | null>(null)
  const { data: checkins } = useCheckins(room.id, archived)
  const mayCreate = !room.archived && can(room.myRole, 'item.create')
  const create = mayCreate ? <Button onClick={() => setCreating({})}><Plus />Buat pertanyaan</Button> : null
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Tabs value={archived ? 'arsip' : 'aktif'} onValueChange={value => setArchived(value === 'arsip')}>
        <TabsList><TabsTrigger value="aktif">Pertanyaan</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList>
      </Tabs>
      {create}
    </div>
    {!checkins ? <div className="h-32" role="status" aria-label="Memuat" />
      : !checkins.length ? (archived ? <p className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">Belum ada yang diarsipkan.</p>
        : <EmptyState icon={MessageCircleQuestion} title="Belum ada pertanyaan rutin"
          description="Pertanyaan yang ditanyakan otomatis, misalnya setiap hari kerja jam 9. Ganti laporan harian lewat WhatsApp dengan jawaban yang terkumpul rapi."
          action={mayCreate ? <div className="flex flex-wrap justify-center gap-2">{EXAMPLES.map(example => <Button key={example} variant="outline" onClick={() => setCreating({ question: example })}>“{example}”</Button>)}</div> : undefined} />)
      : <ul className="divide-y rounded-lg border">{checkins.map(checkin => <CheckinRow key={checkin.id} checkin={checkin} />)}</ul>}
    <CheckinDialog me={me} open={!!creating} onOpenChange={open => { if (!open) setCreating(null) }} roomId={room.id} question={creating?.question} />
  </div>
}

export default function RoomCheckins() {
  return <RoomWorkspace>{(room, me) => <Checkins room={room} me={me} />}</RoomWorkspace>
}
