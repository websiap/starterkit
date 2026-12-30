/** @jsxImportSource react */
// Pieces the app's pages share: people, posts, and a write that tells how it went.
import { toast } from 'sonner'
import { Avatar, AvatarFallback, AvatarImage } from '@/ui/components/avatar'
import { request } from '@/ui/shared'
import { postPath, type Person, type ReviewItem } from '../contract'
import { ago, initials, nf, timeOf } from '../format'
import Markdown from './Markdown'
import { LINK, TAG } from './styles'

export const Ago = ({ at }: { at: string }) => <time dateTime={at} title={timeOf(at)}>{ago(at)}</time>
export const PersonAvatar = ({ person }: { person: Person | null }) => <Avatar className="size-7">
  {person?.avatar && <AvatarImage src={person.avatar} alt="" referrerPolicy="no-referrer" />}<AvatarFallback className="text-[0.65rem] font-semibold">{person ? initials(person.name) : '?'}</AvatarFallback></Avatar>
export const Author = ({ person }: { person: Person | null }) => person
  ? <><a className="font-medium text-foreground hover:underline" href={`/u/${person.handle}`}>{person.name}</a>{person.points !== null && <> <span title="Poin reputasi" className="tabular-nums">{nf(person.points)}</span></>}</>
  : <span className="italic">Pengguna dihapus</span>

/** A question or an answer as a moderator reads it: who, what, and the whole text. */
export const Post = ({ post }: { post: ReviewItem }) => <div className="min-w-0 space-y-3">
  <div className="flex flex-wrap items-center gap-2 text-sm"><PersonAvatar person={post.author} /><span className="text-muted-foreground"><Author person={post.author} /> {post.kind === 'question' ? 'bertanya' : 'menjawab'} <Ago at={post.created_at} /></span></div>
  {post.kind === 'question'
    ? <><h2 className="text-lg font-semibold break-words">{post.question.title}</h2><div className="flex flex-wrap gap-1.5">{post.tags.map(tag => <span key={tag.slug} className={TAG}>{tag.name}</span>)}</div></>
    : <p className="text-sm text-muted-foreground">Pada pertanyaan <a className={LINK} href={postPath(post)}>{post.question.title}</a></p>}
  <Markdown source={post.body} />
</div>

export const problem = (error: unknown) => { toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.') }
/** A write from a button: says how it went. The lists on the page load again by themselves (`request`). */
export async function run<T>(path: string, method: string, message: string | ((result: T) => string), body?: unknown): Promise<boolean> {
  try { const result = await request<T>(path, method, body); toast.success(typeof message === 'string' ? message : message(result)); return true } catch (error) { problem(error); return false }
}
