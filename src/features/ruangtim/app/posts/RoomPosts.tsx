/** @jsxImportSource react */
// A room's Pengumuman tab: the announcements (active and archived), each with author, date, recipients, comments,
// and whether it is still active; "Buat pengumuman" for those who may.
import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, Megaphone, MessageSquare, Plus, Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState } from '@/ui/page'
import { cn } from '@/ui/utils'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import type { PostSummary } from '../../contract-comm'
import { usePosts } from '../comm'
import { dateFormat, relativeTime } from '../format'
import { RoomWorkspace } from '../RoomWorkspace'

const PostDialog = lazy(() => import('./PostDialog'))

export function PostStatus({ post, timeZone }: { post: Pick<PostSummary, 'closed' | 'closesAt' | 'archived'>; timeZone: string }) {
  if (post.archived) return <Badge variant="outline">Diarsipkan</Badge>
  if (post.closed) return <Badge variant="secondary">Selesai</Badge>
  return <span className="flex items-center gap-1.5">
    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Aktif</Badge>
    {post.closesAt && <span className="text-xs text-muted-foreground">Selesai otomatis {dateFormat(timeZone).format(post.closesAt)}</span>}
  </span>
}

function PostRow({ post, timeZone }: { post: PostSummary; timeZone: string }) {
  return <li>
    <Link to={`/app/ruang/${post.roomId}/pengumuman/${post.id}`} className="flex items-start gap-3 px-3 py-3 hover:bg-accent/50">
      <span className={cn('mt-2 size-2 shrink-0 rounded-full', post.unread ? 'bg-primary' : 'bg-transparent')} aria-label={post.unread ? 'Belum dibaca' : undefined} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className={cn('flex items-center gap-1.5 truncate', post.unread && 'font-semibold')}>{post.secret && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Rahasia" />}{post.title}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{post.author?.fullName ?? 'Mantan anggota'} · {relativeTime(post.createdAt)}</span>
          <span className="flex items-center gap-1"><Users className="size-3.5" />{post.recipients} penerima</span>
          <span className="flex items-center gap-1"><MessageSquare className="size-3.5" />{post.comments}</span>
        </p>
      </div>
      <PostStatus post={post} timeZone={timeZone} />
    </Link>
  </li>
}

function Posts({ room, me }: { room: Room; me: Me }) {
  const [archived, setArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const { data: posts } = usePosts(room.id, archived)
  const mayCreate = !room.archived && can(room.myRole, 'item.create')
  const create = mayCreate ? <Button onClick={() => setCreating(true)}><Plus />Buat pengumuman</Button> : null
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Tabs value={archived ? 'arsip' : 'aktif'} onValueChange={value => setArchived(value === 'arsip')}>
        <TabsList><TabsTrigger value="aktif">Pengumuman</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList>
      </Tabs>
      {create}
    </div>
    {!posts ? <div className="h-32" role="status" aria-label="Memuat" />
      : !posts.length ? <EmptyState icon={Megaphone} title={archived ? 'Belum ada yang diarsipkan' : 'Belum ada pengumuman'}
        description={archived ? undefined : 'Contoh: "Libur 25 Desember, kantor tutup" atau "Isu vendor A, selesaikan sebelum 28 Nov". Penerima menandai sudah membaca.'}
        action={archived ? undefined : create} />
      : <ul className="divide-y rounded-lg border">{posts.map(post => <PostRow key={post.id} post={post} timeZone={me.company.timeZone} />)}</ul>}
    {creating && <Suspense fallback={null}><PostDialog me={me} open onOpenChange={setCreating} roomId={room.id} /></Suspense>}
  </div>
}

export default function RoomPosts() {
  return <RoomWorkspace>{(room, me) => <Posts room={room} me={me} />}</RoomWorkspace>
}
