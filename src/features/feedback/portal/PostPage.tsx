/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { POST_LIMITS, type Comment, type PostDetail } from '../contract'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ago, portalPath } from './format'
import { storedToken, visitorApi } from './visitor-api'

type Props = { slug: string; initial: PostDetail; actions: HTMLElement; onError: (error: unknown) => void }

/**
 * The visitor's side of a post page: comments with replies and a form, and the author's "Ubah" and "Hapus" (rendered
 * into `actions`, under the post). The server's copy shows the same comments to everyone; this one, read again with
 * the visitor's token, knows which are theirs.
 */
export function PostPage({ slug, initial, actions, onError }: Props) {
  const [post, setPost] = useState(initial)
  const reload = () => visitorApi<PostDetail>(slug, `/posts/${initial.id}`).then(setPost, onError)
  useEffect(() => { if (storedToken(slug)) void reload() }, [])

  const top = post.comments.filter(comment => comment.parent_id === null)
  return <>
    {createPortal(<OwnPost slug={slug} post={post} onChange={setPost} onError={onError} />, actions)}
    <h2 id="fb-comments-title" className="text-lg font-semibold">Komentar ({post.comment_count})</h2>
    {top.length === 0 && <p className="mt-3 text-muted-foreground">Belum ada komentar.</p>}
    {top.map(comment => <div key={comment.id} className="border-t py-4">
      <CommentView slug={slug} comment={comment} onChange={reload} onError={onError} />
      {post.comments.filter(reply => reply.parent_id === comment.id).map(reply => <div key={reply.id} className="ml-6 mt-3 border-l pl-4">
        <CommentView slug={slug} comment={reply} onChange={reload} onError={onError} />
      </div>)}
      {!comment.deleted && <ReplyBox slug={slug} postId={post.id} parentId={comment.id} onDone={reload} onError={onError} />}
    </div>)}
    <CommentForm slug={slug} postId={post.id} parentId={null} onDone={reload} onError={onError} />
  </>
}

const TeamBadge = () => <span className="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Tim</span>

function CommentView({ slug, comment, onChange, onError }: { slug: string; comment: Comment; onChange: () => unknown; onError: (error: unknown) => void }) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(comment.body)
  if (comment.deleted) return <p className="text-sm italic text-muted-foreground">Komentar dihapus.</p>
  async function save(event: FormEvent) {
    event.preventDefault()
    try { await visitorApi(slug, `/comments/${comment.id}`, 'PUT', { body }); setEditing(false); await onChange() } catch (error) { onError(error) }
  }
  async function remove() {
    if (!confirm('Hapus komentar ini?')) return
    try { await visitorApi(slug, `/comments/${comment.id}`, 'DELETE'); await onChange() } catch (error) { onError(error) }
  }
  return <>
    <p className="text-sm">
      <b>{comment.author.name}</b>{comment.author.kind === 'staff' && <TeamBadge />} <span className="text-muted-foreground">{ago(comment.created_at)}{comment.edited_at !== null && ' · diubah'}</span>
    </p>
    {editing
      ? <form onSubmit={save} className="mt-2 space-y-2">
        <Textarea aria-label="Ubah komentar" value={body} onChange={event => setBody(event.target.value)} maxLength={POST_LIMITS.comment} required />
        <div className="flex gap-2"><Button size="sm" type="submit">Simpan</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Batal</Button></div>
      </form>
      : <p className="mt-1 whitespace-pre-line">{comment.body}</p>}
    {comment.mine && !editing && <div className="mt-1 flex gap-1">
      <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Ubah</Button>
      <Button size="sm" variant="ghost" onClick={() => void remove()}>Hapus</Button>
    </div>}
  </>
}

function ReplyBox(props: { slug: string; postId: number; parentId: number; onDone: () => unknown; onError: (error: unknown) => void }) {
  const [open, setOpen] = useState(false)
  if (!open) return <Button size="sm" variant="ghost" className="mt-1" onClick={() => setOpen(true)}>Balas</Button>
  return <div className="ml-6 mt-3"><CommentForm {...props} onDone={async () => { setOpen(false); await props.onDone() }} onCancel={() => setOpen(false)} /></div>
}

function CommentForm({ slug, postId, parentId, onDone, onError, onCancel }: { slug: string; postId: number; parentId: number | null; onDone: () => unknown; onError: (error: unknown) => void; onCancel?: () => void }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const id = `fb-comment-${parentId ?? 'new'}`
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await visitorApi(slug, `/posts/${postId}/comments`, 'POST', { body, parentId }); setBody(''); await onDone() } catch (error) { onError(error) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} className={parentId === null ? 'mt-6 space-y-2' : 'space-y-2'}>
    <Label htmlFor={id}>{parentId === null ? 'Tulis komentar' : 'Balasan'}</Label>
    <Textarea id={id} value={body} onChange={event => setBody(event.target.value)} maxLength={POST_LIMITS.comment} required rows={parentId === null ? 4 : 2} disabled={busy}
      placeholder={parentId === null ? 'Ceritakan kebutuhanmu' : undefined} autoFocus={parentId !== null} />
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={busy}>{busy ? 'Mengirim…' : parentId === null ? 'Kirim komentar' : 'Kirim balasan'}</Button>
      {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Batal</Button>}
    </div>
  </form>
}

/** The author's own post: change or delete it within 15 minutes, while nobody else voted or commented. */
function OwnPost({ slug, post, onChange, onError }: { slug: string; post: PostDetail; onChange: (post: PostDetail) => void; onError: (error: unknown) => void }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ title: post.title, body: post.body })
  if (!post.editable) return null
  async function save(event: FormEvent) {
    event.preventDefault()
    try { const saved = await visitorApi<PostDetail>(slug, `/posts/${post.id}`, 'PUT', form); onChange(saved); location.reload() } catch (error) { onError(error) }
  }
  async function remove() {
    if (!confirm('Hapus masukan ini?')) return
    try { await visitorApi(slug, `/posts/${post.id}`, 'DELETE'); location.href = portalPath(slug) } catch (error) { onError(error) }
  }
  if (!editing) return <div className="mt-4 flex flex-wrap items-center gap-2">
    <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Ubah</Button>
    <Button size="sm" variant="ghost" onClick={() => void remove()}>Hapus</Button>
    <span className="text-xs text-muted-foreground">Bisa diubah 15 menit setelah dikirim, selama belum ada tanggapan.</span>
  </div>
  return <form onSubmit={save} className="mt-4 space-y-3 rounded-lg border p-4">
    <div className="space-y-2"><Label htmlFor="fb-own-title">Judul</Label>
      <Input id="fb-own-title" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} required minLength={POST_LIMITS.titleMin} maxLength={POST_LIMITS.title} /></div>
    <div className="space-y-2"><Label htmlFor="fb-own-body">Detail</Label>
      <Textarea id="fb-own-body" value={form.body} onChange={event => setForm({ ...form, body: event.target.value })} maxLength={POST_LIMITS.body} rows={5} /></div>
    <div className="flex gap-2"><Button size="sm" type="submit">Simpan</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Batal</Button></div>
  </form>
}
