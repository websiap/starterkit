/** @jsxImportSource react */
// One announcement: body, attachments, then the shared footer (Cheers · Komentar · Diterima oleh). Opening it marks
// it read. Its author and room leaders edit, finish, archive, and make it secret or public (with confirmation).
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Archive, ArchiveRestore, CheckCircle2, ChevronLeft, Lock, LockOpen, MoreHorizontal, Pencil, RotateCcw, ShieldCheck } from 'lucide-react'
import { ItemAccessDialog } from '../ItemAccess'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import type { PostDetail } from '../../contract-comm'
import { Attachments, Cheers, Comments, Section } from '../card/CardParts'
import { postKey, quietPost, useCommentsOf, usePost } from '../comm'
import { SensitiveDialog } from '../feedback'
import { dateTimeFormat } from '../format'
import { PersonAvatar } from '../people'
import { RichView } from '../RichText'
import { RoomWorkspace } from '../RoomWorkspace'
import { act } from '../tasks'
import { PostStatus } from './RoomPosts'

const PostDialog = lazy(() => import('./PostDialog'))

function ReadBy({ post }: { post: PostDetail }) {
  const read = post.readers.filter(reader => reader.readAt !== null)
  return <Popover>
    <PopoverTrigger asChild><Button variant="outline" size="sm">Diterima oleh {read.length} dari {post.readers.length} anggota</Button></PopoverTrigger>
    <PopoverContent align="start" className="w-72 p-2">
      <ul className="max-h-72 space-y-1 overflow-y-auto">{post.readers.map(reader => <li key={reader.id} className="flex items-center gap-2 px-1 text-sm">
        <PersonAvatar id={reader.id} name={reader.fullName} className="size-6" />
        <span className="flex-1 truncate">{reader.fullName}</span>
        <span className="text-xs text-muted-foreground">{reader.readAt ? 'Sudah baca' : 'Belum'}</span>
      </li>)}</ul>
    </PopoverContent>
  </Popover>
}

function Post({ postId, room, me }: { postId: number; room: Room; me: Me }) {
  const { data: post, error } = usePost(postId)
  const [editing, setEditing] = useState(false)
  const [secretChange, setSecretChange] = useState(false)
  const [access, setAccess] = useState(false)
  useEffect(() => { quietPost(`${postKey(postId)}/read`) }, [postId])
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!post) return <div className="h-40" role="status" aria-label="Memuat" />
  const people = room.members.map(member => ({ id: member.id, fullName: member.fullName }))
  const change = (body: Record<string, unknown>, message: string) => void act(postKey(post.id), 'PATCH', body, message)
  return <article className="max-w-3xl space-y-6">
    <div className="space-y-3">
      <Link to={`/app/ruang/${room.id}/pengumuman`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Semua pengumuman</Link>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">{post.secret && <Lock className="size-4 text-muted-foreground" aria-label="Rahasia" />}{post.title}</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5"><PersonAvatar id={post.author?.id ?? 0} name={post.author?.fullName ?? 'Mantan anggota'} className="size-5" />{post.author?.fullName ?? 'Mantan anggota'}</span>
            <span>{dateTimeFormat(me.company.timeZone).format(post.createdAt)}</span>
            <PostStatus post={post} timeZone={me.company.timeZone} />
          </div>
        </div>
        {post.allowed.edit && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Aksi pengumuman"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Ubah</DropdownMenuItem>
            {post.closed
              ? <DropdownMenuItem onSelect={() => change({ closed: false }, 'Pengumuman aktif lagi.')}><RotateCcw />Aktifkan lagi</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ closed: true }, 'Pengumuman ditandai selesai.')}><CheckCircle2 />Tandai selesai</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setAccess(true)}><ShieldCheck />Peran khusus</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSecretChange(true)}>{post.secret ? <><LockOpen />Jadikan publik</> : <><Lock />Rahasiakan</>}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {post.archived
              ? <DropdownMenuItem onSelect={() => change({ archived: false }, 'Pengumuman dipulihkan.')}><ArchiveRestore />Pulihkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ archived: true }, 'Pengumuman diarsipkan.')}><Archive />Arsipkan</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
    </div>
    {post.body ? <RichView doc={post.body} className="text-[15px]" /> : <p className="text-sm text-muted-foreground">Tanpa isi.</p>}
    {(post.files.length > 0 || post.allowed.edit) && <Section title="Lampiran">
      <Attachments files={post.files} archived={room.archived} canEdit={post.allowed.edit} meId={me.id} leader={can(room.myRole, 'item.edit')} targetType="post" targetId={post.id} where="pengumuman ini" />
    </Section>}
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      <Cheers target="post" id={post.id} cheers={post.cheers} disabled={!post.allowed.comment} />
      <span className="flex-1" />
      <ReadBy post={post} />
    </div>
    <PostComments post={post} people={people} />
    {editing && <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Membuka pengumuman…</p>}><PostDialog me={me} open onOpenChange={setEditing} post={post} /></Suspense>}
    <ItemAccessDialog type="post" id={post.id} open={access} onOpenChange={setAccess} />
    <SensitiveDialog open={secretChange} onOpenChange={setSecretChange} title={post.secret ? 'Jadikan pengumuman publik?' : 'Rahasiakan pengumuman?'}
      effect={post.secret ? `Semua anggota ${room.name} akan bisa melihat pengumuman ini.` : `Pengumuman ini hanya akan terlihat oleh ${post.recipients} penerimanya, pembuatnya, dan Administrator.`}
      action={post.secret ? 'Jadikan publik' : 'Rahasiakan pengumuman'}
      onConfirm={async () => { if (await act(postKey(post.id), 'PATCH', { secret: !post.secret })) { toast.success(post.secret ? 'Pengumuman kini publik.' : 'Pengumuman dirahasiakan.'); setSecretChange(false) } }} />
  </article>
}

function PostComments({ post, people }: { post: PostDetail; people: { id: number; fullName: string }[] }) {
  const path = `${postKey(post.id)}/comments`
  const { data: comments = [] } = useCommentsOf(path)
  return <Section title={`Komentar (${comments.length})`}>
    <Comments path={path} comments={comments} people={people} canComment={post.allowed.comment} empty="Belum ada komentar. Pakai pengumuman ini sebagai utas diskusi." />
  </Section>
}

export default function PostPage() {
  const postId = Number(useParams().postId)
  return <RoomWorkspace>{(room, me) => <Post postId={postId} room={room} me={me} />}</RoomWorkspace>
}
