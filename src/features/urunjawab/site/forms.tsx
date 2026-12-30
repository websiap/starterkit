/** @jsxImportSource react */
// Writing: the ask page, the edit page and sheet, and the answer form, with one Markdown editor (docs/urunjawab/SPEC.md, section 5).
import { Bold, Code, Eye, Link as LinkIcon, List, SquareCode, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { ACTION, LINK, REVIEW_NOTE, TAG } from '../app/styles'
import { flash } from '../app/flash'
import { LIMITS, MESSAGES, postPath, questionPath, type EditablePost, type PostStatus, type Tag } from '../contract'
import type { Similar } from '../queries'
import { useTurnstile } from './turnstile-widget'

const Preview = lazy(() => import('../app/Markdown'))
type Saved = { id: number; question_id: number; slug: string; status: PostStatus }

const TOOLS = [
  { icon: Bold, label: 'Tebal', before: '**', after: '**' }, { icon: Code, label: 'Kode dalam kalimat', before: '`', after: '`' },
  { icon: SquareCode, label: 'Blok kode', before: '\n```\n', after: '\n```\n' }, { icon: LinkIcon, label: 'Tautan', before: '[', after: '](https://)' }, { icon: List, label: 'Daftar', before: '\n- ', after: '' },
] as const

function Editor({ id, value, onChange, placeholder, tall = false }: { id: string; value: string; onChange: (value: string) => void; placeholder?: string; tall?: boolean }) {
  const height = tall ? 'min-h-[45svh]' : 'min-h-48'
  const [preview, setPreview] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  function wrap(before: string, after: string) {
    const { selectionStart: start, selectionEnd: end } = box.current!
    // At once, so typing goes on right after the click.
    flushSync(() => onChange(value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end)))
    box.current!.focus()
    box.current!.setSelectionRange(start + before.length, end + before.length)
  }
  return <div className="overflow-hidden rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
    <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/60 px-1.5 py-1">
      {TOOLS.map(({ icon: Icon, label, before, after }) => <button key={label} type="button" className={ACTION} aria-label={label} title={label} disabled={preview} onClick={() => wrap(before, after)}><Icon /></button>)}
      <button type="button" className={`${ACTION} ml-auto`} aria-pressed={preview} onClick={() => setPreview(!preview)}><Eye />Pratinjau</button>
    </div>
    {preview && <div className={`${height} px-3 py-2`}>{value.trim() ? <Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Preview source={value} /></Suspense> : <p className="text-sm text-muted-foreground">Belum ada isi.</p>}</div>}
    <textarea id={id} ref={box} rows={9} value={value} hidden={preview} onChange={event => onChange(event.target.value)} maxLength={LIMITS.body[1]} placeholder={placeholder}
      className={`${height} block w-full resize-y bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground md:text-sm`} />
  </div>
}

/** Sends once at a time, shows a refusal, and keeps what was written. Leaving with unsent text asks first. */
function useSending(dirty: boolean) {
  const [busy, setBusy] = useState(false)
  const leaving = useRef(false)
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => { if (!leaving.current) event.preventDefault() }
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [dirty])
  async function send(run: () => Promise<string>, onRefused?: () => void) {
    setBusy(true)
    try {
      const next = await run()
      leaving.current = true
      // The same page with another #hash would only scroll.
      if (new URL(next, location.href).pathname === location.pathname) { history.replaceState(null, '', next); location.reload() } else location.href = next
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')
      onRefused?.()
      setBusy(false)
    }
  }
  return { busy, send }
}
const Waiting = ({ approved, children }: { approved: boolean; children?: ReactNode }) => approved ? null : <div className="space-y-3"><p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">{REVIEW_NOTE}</p>{children}</div>

export function AnswerForm({ question, approved, turnstile }: { question: number; approved: boolean; turnstile: string }) {
  const [body, setBody] = useState('')
  const { busy, send } = useSending(body.trim() !== '')
  const check = useTurnstile(turnstile)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(async () => {
      const saved = await request<Saved>(`/api/urunjawab/questions/${question}/answers`, 'POST', { body, turnstile: check.token })
      flash(saved.status === 'pending' ? MESSAGES.pending : 'Jawaban terkirim.')
      return questionPath({ id: question, slug: saved.slug }, saved.id)
    }, check.reset)
  }
  return <form className="space-y-4" onSubmit={submit}>
    <h2 className="text-lg font-semibold"><label htmlFor="jawabanmu">Jawabanmu</label></h2>
    <Waiting approved={approved}>{check.enabled && <div ref={check.ref} />}</Waiting>
    <Editor id="jawabanmu" value={body} onChange={setBody} placeholder="Jelaskan jawabannya, dengan contoh kalau ada." />
    <Button disabled={busy || (check.enabled && !check.token)}>Kirim jawaban</Button>
  </form>
}

export function AskPage({ title: startTitle, approved, createTag, turnstile }: { title: string; approved: boolean; createTag: boolean; turnstile: string }) {
  const [title, setTitle] = useState(startTitle)
  const [body, setBody] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const { busy, send } = useSending(body.trim() !== '')
  const check = useTurnstile(turnstile)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(async () => {
      const saved = await request<Saved>('/api/urunjawab/questions', 'POST', { title, body, tags, turnstile: check.token })
      if (saved.status !== 'pending') return questionPath({ id: saved.id, slug: saved.slug })
      flash(MESSAGES.pending)
      return '/app/tulisan'
    }, check.reset)
  }
  return <form className="space-y-6" onSubmit={submit}>
    <h1 className="text-2xl font-semibold tracking-tight">Ajukan pertanyaan</h1>
    <Waiting approved={approved}>{check.enabled && <div ref={check.ref} />}</Waiting>
    <TitleField value={title} onChange={setTitle} />
    <SimilarQuestions title={title} />
    <div className="space-y-2"><Label htmlFor="isi">Isi pertanyaan</Label><Editor id="isi" value={body} onChange={setBody} placeholder="Apa yang kamu coba, apa hasilnya, dan apa yang kamu harapkan?" /></div>
    <TagField tags={tags} onChange={setTags} createTag={createTag} />
    <div className="flex gap-2"><Button disabled={busy || (check.enabled && !check.token)}>Kirim pertanyaan</Button><Button variant="ghost" asChild><a href="/">Batal</a></Button></div>
  </form>
}

export function EditPage({ id, createTag }: { id: number; createTag: boolean }) {
  const [post, setPost] = useState<EditablePost | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { request<EditablePost>(`/api/urunjawab/posts/${id}`).then(setPost, reason => setError(reason instanceof Error ? reason.message : 'Gagal memuat.')) }, [id])
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>
  return post ? <EditForm post={post} createTag={createTag} /> : <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
}
/** What the edit page and the edit sheet share. `onSaved` runs before the page changes. */
function useEditing(post: EditablePost, createTag: boolean, sheet = false, onSaved?: () => void) {
  const question = post.kind === 'question'
  const [title, setTitle] = useState(post.title)
  const [body, setBody] = useState(post.body)
  const [tags, setTags] = useState(post.tags)
  const dirty = title !== post.title || body !== post.body || tags.join() !== post.tags.join()
  const { busy, send } = useSending(dirty)
  const save = () => void send(async () => {
    const saved = await request<Saved>(`/api/urunjawab/posts/${post.id}`, 'PUT', { body, updated_at: post.updated_at, ...(question ? { title, tags } : {}) })
    flash(saved.status === 'pending' ? MESSAGES.pending : 'Perubahan disimpan.')
    onSaved?.()
    return questionPath({ id: saved.question_id, slug: saved.slug }, question ? null : post.id)
  })
  const fields = <>
    {!post.mine && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Ini tulisan orang lain. Penulisnya diberi tahu, dan versi sebelumnya tersimpan di riwayat.</p>}
    {question ? <TitleField value={title} onChange={setTitle} /> : !sheet && <p className="text-sm text-muted-foreground">Untuk pertanyaan <a className={LINK} href={postPath(post)}>{post.question.title}</a></p>}
    <div className="space-y-2"><Label htmlFor="isi">{question ? 'Isi pertanyaan' : 'Isi jawaban'}</Label><Editor id="isi" value={body} onChange={setBody} tall={sheet} /></div>
    {question && <TagField tags={tags} onChange={setTags} createTag={createTag} />}
  </>
  return { heading: question ? 'Sunting pertanyaan' : 'Sunting jawaban', fields, dirty, busy, save }
}
function EditForm({ post, createTag }: { post: EditablePost; createTag: boolean }) {
  const { heading, fields, busy, save } = useEditing(post, createTag)
  return <form className="space-y-6" onSubmit={event => { event.preventDefault(); save() }}>
    <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
    {fields}
    <div className="flex gap-2"><Button disabled={busy}>Simpan perubahan</Button><Button variant="ghost" asChild><a href={postPath(post)}>Batal</a></Button></div>
  </form>
}
/** Editing over the question page. It closes once saved: an answer being written may still keep the page from loading again. */
export function EditSheet({ post, createTag, onClose }: { post: EditablePost; createTag: boolean; onClose: () => void }) {
  const { heading, fields, dirty, busy, save } = useEditing(post, createTag, true, onClose)
  return <FormSheet open wide onOpenChange={onClose} title={heading} dirty={dirty} busy={busy} onSubmit={save} submitLabel="Simpan perubahan">{fields}</FormSheet>
}

const TitleField = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => <div className="space-y-2">
  <Label htmlFor="judul">Judul</Label>
  <Input id="judul" value={value} maxLength={LIMITS.title[1]} onChange={event => onChange(event.target.value)} placeholder="Contoh: Kenapa tanggal mundur satu hari setelah disimpan?" aria-describedby="judul-petunjuk" />
  <p id="judul-petunjuk" className="text-xs text-muted-foreground">Tulis masalahnya dalam satu kalimat, 15–150 karakter.</p>
</div>

/** Questions like the title being typed, from 10 characters and after a pause. */
function SimilarQuestions({ title }: { title: string }) {
  const [items, setItems] = useState<Similar[]>([])
  useEffect(() => {
    if (title.trim().length < 10) { setItems([]); return }
    let current = true
    const timer = setTimeout(() => {
      // A failure only means no suggestions.
      request<{ items: Similar[] }>(`/api/urunjawab/similar?q=${encodeURIComponent(title)}`).then(found => { if (current) setItems(found.items) }, () => {})
    }, 500)
    return () => { current = false; clearTimeout(timer) }
  }, [title])
  return <div aria-live="polite" className="empty:hidden">{items.length > 0 && <div className="rounded-lg border bg-muted/50 p-4">
    <p className="text-sm font-medium">Mungkin sudah terjawab di sini:</p>
    <ul className="mt-2 space-y-1.5 text-sm">{items.map(item => <li key={item.id} className="flex items-start justify-between gap-3">
      <a className="min-w-0 break-words text-primary hover:underline" target="_blank" rel="noopener" href={questionPath(item)}>{item.title}</a>
      <span className="shrink-0 text-xs text-muted-foreground">{item.accepted ? 'terjawab' : `${item.answer_count} jawaban`}</span></li>)}</ul>
  </div>}</div>
}

function TagField({ tags, onChange, createTag }: { tags: string[]; onChange: (tags: string[]) => void; createTag: boolean }) {
  const [known, setKnown] = useState<Tag[] | null>(null)
  const [text, setText] = useState('')
  useEffect(() => { request<{ items: Tag[] }>('/api/urunjawab/tags').then(found => setKnown(found.items), () => {}) }, [])
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const left = (known ?? []).filter(tag => !tags.some(chosen => same(chosen, tag.name)))
  function add(value: string) {
    const name = value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
    // The tag's own spelling when it exists.
    const tag = known?.find(item => same(item.name, name) || same(item.slug, name))?.name ?? name
    if (tag && !tags.some(chosen => same(chosen, tag))) onChange([...tags, tag])
    setText('')
  }
  const suggestions = left.filter(tag => text.trim() && tag.name.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 6)
  const none = known?.length === 0
  if (none && !createTag) return <p className="rounded-lg bg-muted px-3 py-2 text-sm">Komunitas ini belum punya tag, jadi pertanyaanmu dikirim tanpa tag.</p>
  return <div className="space-y-2">
    <Label htmlFor="tag">Tag</Label>
    <div className="flex flex-wrap items-center gap-2">
      {tags.map(tag => <span key={tag} className={`${TAG} gap-1`}>{tag}<button type="button" className="-mr-1 rounded p-0.5 hover:bg-accent" aria-label={`Hapus tag ${tag}`} onClick={() => onChange(tags.filter(other => other !== tag))}><X className="size-3" /></button></span>)}
      {tags.length < LIMITS.tags[1] && <Input id="tag" className="w-48" value={text} maxLength={LIMITS.tagName[1]} placeholder="Tambah tag" autoComplete="off" aria-describedby="tag-petunjuk"
        onChange={event => event.target.value.endsWith(',') ? add(event.target.value) : setText(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add(text) } }} onBlur={() => add(text)} />}
    </div>
    {suggestions.length > 0 && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tag yang cocok">{suggestions.map(tag =>
      // Before the input's blur would take the unfinished text as a tag.
      <button key={tag.id} type="button" className={`${TAG} border border-input bg-background hover:bg-accent`} onPointerDown={event => event.preventDefault()} onClick={() => add(tag.name)}>{tag.name}</button>)}</div>}
    <p id="tag-petunjuk" className="text-xs text-muted-foreground">{none ? 'Belum ada tag, jadi boleh dikosongkan.' : '1 sampai 5 tag.'} Tekan Enter setelah tiap tag. {createTag ? 'Tag baru dibuat saat pertanyaan dikirim.' : 'Pilih dari tag yang tersedia.'}</p>
  </div>
}
