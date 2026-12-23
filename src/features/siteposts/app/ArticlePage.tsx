/** @jsxImportSource react */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Copy, ExternalLink, ImagePlus, LoaderCircle, Lock, Pencil, RotateCw, Save, SearchCheck, Send, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { ago, formatBytes, formatDateTime } from '@/features/sites/app/format'
import { openAdmin } from '@/features/sites/app/openAdmin'
import {
  addTags, ARTICLE_LIMITS, ARTICLE_MESSAGES, articleState, isLocked, SEND_AS, sendProblem, wordCount,
  type Article, type ArticleInput, type Publication, type PublicationStatus,
} from '@/features/siteposts/article'
import { blocksOf, byteLength } from '@/features/siteposts/blocks'
import { parseRichDoc } from '@/features/siteposts/richtext'
import { LOCALE } from '@/locale'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { queryClient, request, RequestError, send, useUnsaved } from '@/ui/shared'
import { imageUrl, titleOf } from './ArticlesPage'
import { prepareImage } from './prepareImage'
import { RichEditor, RichView } from './RichText'
import { SendDialog } from './SendDialog'

// SPEC section 15: one article. A draft shows the editor; from its first send on it is locked and shows the result per site.

const failure = (error: unknown) => error instanceof Error ? error.message : 'Gagal. Coba lagi.'

export default function ArticlePage() {
  const { id } = useParams()
  const path = `/api/articles/${id}`
  const { data: article, error } = useQuery<Article>({
    queryKey: [path], refetchInterval: ({ state }) => state.data && articleState(state.data.publications) === 'sending' ? 3_000 : false,
  })
  // A new number loads the stored draft into a fresh editor.
  const [loaded, setLoaded] = useState(0)
  const [sending, setSending] = useState<'send' | 'retry' | null>(null)

  // Says once when a send ends while the page is open.
  const state = article && articleState(article.publications)
  const before = useRef(state)
  useEffect(() => {
    if (before.current === 'sending' && article && state !== 'sending') {
      const bad = article.publications.filter(p => p.status !== 'sent').length
      if (bad) toast.error(`${bad} situs belum berhasil. Lihat Hasil kirim.`)
      else toast.success('Tulisan terkirim ke semua situs.')
    }
    before.current = state
  }, [article, state])

  if (error && !article) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <h1 className="text-xl font-semibold">{error.message}</h1>
    <Button variant="outline" asChild><Link to="/app/articles">Kembali ke Tulisan</Link></Button>
  </div>
  if (!article) return <p role="status" className="text-sm text-muted-foreground">Memuat tulisan…</p>

  return <>
    {isLocked(article.publications) ? <SentView article={article} onSend={setSending} />
      : <DraftEditor key={`${article.id}-${loaded}`} article={article} onSend={setSending} onReload={async () => { await queryClient.refetchQueries({ queryKey: [path] }); setLoaded(loaded + 1) }} />}
    {sending && <SendDialog article={article} retry={sending === 'retry'} onClose={() => setSending(null)} />}
  </>
}

/** Writing. Stored with Simpan, and before Kirim; the image is stored when it is chosen. */
function DraftEditor({ article, onSend, onReload }: { article: Article; onSend: (kind: 'send' | 'retry') => void; onReload: () => Promise<void> }) {
  const path = `/api/articles/${article.id}`
  const [title, setTitle] = useState(article.title)
  const [doc, setDoc] = useState(article.doc)
  const [excerpt, setExcerpt] = useState(article.excerpt)
  const [tags, setTags] = useState(article.tags)
  const [alt, setAlt] = useState(article.alt)
  const [tag, setTag] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const version = useRef(article.version)
  // What was typed while a save was on its way is not in it.
  const edits = useRef(0)
  useUnsaved(dirty, busy)
  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); edits.current++; setDirty(true) }

  const [chars, setChars] = [[...excerpt].length, change(setExcerpt)]
  const written = useDeferredValue(doc)
  const { words, bytes } = useMemo(() => { const parsed = parseRichDoc(written); return parsed ? { words: wordCount(parsed), bytes: byteLength(blocksOf(parsed)) } : { words: 0, bytes: ARTICLE_LIMITS.bytes + 1 } }, [written])

  /** The draft as stored, or null when it could not be. */
  async function save(list = tags): Promise<Article | null> {
    setBusy(true)
    const at = edits.current
    try {
      const saved = await request<Article>(path, 'PUT', { version: version.current, title, doc, excerpt, tags: list, alt } satisfies ArticleInput & { version: number })
      version.current = saved.version
      if (edits.current === at) setDirty(false)
      setStale(false)
      return saved
    } catch (error) {
      if (error instanceof RequestError && error.status === 409 && error.message === ARTICLE_MESSAGES.stale) setStale(true)
      else toast.error(failure(error))
      return null
    } finally { setBusy(false) }
  }
  /** Puts what is typed in the tag field into the list; null when it does not fit. */
  function takeTag(): string[] | null {
    if (!tag.trim()) return tags
    const next = addTags(tags, tag)
    if ('error' in next) { toast.error(next.error); return null }
    if (next.length !== tags.length) change(setTags)(next)
    setTag('')
    return next
  }
  async function start(kind: 'send' | 'retry') {
    const list = takeTag()
    const saved = list && (dirty || list !== tags ? await save(list) : { ...article, title, doc, excerpt, tags, alt })
    if (!saved) return
    // The image is stored by itself, so the page's copy of it is the newest.
    const problem = sendProblem({ ...saved, image: article.image })
    if (problem) toast.error(problem)
    else onSend(kind)
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button variant="ghost" size="sm" className="-ml-2" asChild><Link to="/app/articles"><ArrowLeft />Tulisan</Link></Button>
      <span role="status" className={`order-last w-full text-sm sm:order-none sm:ml-auto sm:w-auto ${dirty ? 'text-warning' : 'text-muted-foreground'}`}>{dirty ? 'Belum disimpan' : `Disimpan ${ago(article.updated_at)}`}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" disabled={busy} onClick={async () => { const list = takeTag(); if (list && await save(list)) toast.success('Draf disimpan.') }}><Save />{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        <Button disabled={busy} onClick={() => void start('send')}><Send />Kirim</Button>
      </div>
    </div>
    {stale && <Alert variant="destructive" role="alert"><AlertDescription className="flex flex-wrap items-center gap-3">
      <span>{ARTICLE_MESSAGES.stale} Yang belum disimpan di tab ini akan hilang.</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void onReload()}>Muat ulang tulisan</Button>
    </AlertDescription></Alert>}
    {article.publications.length > 0 && <>
      <p className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />Semua pengiriman gagal, jadi tulisan ini masih bisa diubah sebelum dikirim ulang.</p>
      <Results article={article} onRetry={() => void start('retry')} />
    </>}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-3">
        <textarea rows={1} maxLength={ARTICLE_LIMITS.title} aria-label="Judul" placeholder="Judul" value={title}
          className="field-sizing-content w-full resize-none bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/60 sm:text-3xl"
          onChange={(event) => change(setTitle)(event.target.value.replace(/\n/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
        <RichEditor value={article.doc} onChange={change(setDoc)}>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">{words.toLocaleString(LOCALE)} kata{bytes > ARTICLE_LIMITS.bytes * 0.8 && <> · <span className={bytes > ARTICLE_LIMITS.bytes ? 'font-medium text-destructive' : 'text-warning'}>
            {bytes > ARTICLE_LIMITS.bytes ? ARTICLE_MESSAGES.tooLong : `${bytes.toLocaleString(LOCALE)} dari 40.000 byte`}</span></>}</p>
        </RichEditor>
        <p className="text-xs text-muted-foreground">Gambar di dalam teks, tabel, dan kolom SEO ditambahkan di situsnya lewat Edit di WordPress setelah tulisan terkirim.</p>
      </div>
      <div className="space-y-6">
        <ImageCard article={article} alt={alt} onAlt={change(setAlt)} />
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <div className="flex justify-between text-sm"><Label htmlFor="excerpt">Ringkasan</Label><span className="text-xs text-muted-foreground">{chars}/{ARTICLE_LIMITS.excerpt}</span></div>
          <Textarea id="excerpt" className="min-h-24" maxLength={ARTICLE_LIMITS.excerpt} placeholder="Boleh dikosongkan" value={excerpt} onChange={(event) => setChars(event.target.value)} />
        </section>
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <Label htmlFor="tag">Tag</Label>
          {tags.length > 0 && <div className="flex flex-wrap gap-1.5">{tags.map(name => <Badge key={name} variant="secondary" className="max-w-full"><span className="truncate">{name}</span>
            <button type="button" className="-m-1 p-1" aria-label={`Hapus tag ${name}`} onClick={() => change(setTags)(tags.filter(other => other !== name))}><X className="size-3" /></button></Badge>)}</div>}
          <Input id="tag" value={tag} placeholder="Ketik lalu Enter" autoComplete="off" onChange={(event) => setTag(event.target.value)} onBlur={takeTag} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); takeTag() } }} />
          <p className="text-xs text-muted-foreground">Tag yang belum ada di situs dibuat otomatis. Kategori dipilih per situs saat mengirim.</p>
        </section>
      </div>
    </div>
  </div>
}

/** The featured image: shrunk in this browser, then stored at once. Its description belongs to the draft. */
function ImageCard({ article, alt, onAlt }: { article: Article; alt: string; onAlt: (alt: string) => void }) {
  const path = `/api/articles/${article.id}/image`
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const { image } = article
  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    try { await work() } catch (error) { toast.error(failure(error)) } finally { setBusy(false) }
  }
  const store = (chosen: File) => run(async () => {
    const form = new FormData()
    form.set('file', new File([await prepareImage(chosen)], 'gambar.jpg', { type: 'image/jpeg' }))
    const response = await send(`/api/articles/${article.id}/upload`, { method: 'PUT', body: form })
    if (!response.ok) throw new Error((await response.json().catch(() => null) as { error?: string } | null)?.error ?? 'Gambar gagal disimpan. Coba lagi.')
    await queryClient.invalidateQueries()
  })
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h2 className="text-sm font-medium">Gambar unggulan</h2>
    {image && !image.missing ? <>
      <img src={imageUrl(article.id, image.sha256)} alt="" className="aspect-video w-full rounded-md border object-cover" />
      <div className="grid gap-2"><Label htmlFor="alt">Deskripsi gambar</Label><Input id="alt" maxLength={ARTICLE_LIMITS.alt} value={alt} onChange={(event) => onAlt(event.target.value)} />
        <p className="text-xs text-muted-foreground">Dibacakan untuk pengunjung yang tidak bisa melihat gambar.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Menyimpan…' : 'Ganti'}</Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(path, 'DELETE'))}>Hapus gambar</Button>
        <span className="ml-auto text-xs text-muted-foreground">{formatBytes(image.bytes)}</span>
      </div>
    </> : <>
      {image?.missing && <p role="alert" className="text-sm text-warning">{ARTICLE_MESSAGES.noImage}</p>}
      <button type="button" disabled={busy} onClick={() => file.current?.click()}
        className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60">
        {busy ? <LoaderCircle className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{busy ? 'Menyimpan gambar…' : 'Pilih gambar'}</button>
      <p className="text-xs text-muted-foreground">JPG, PNG, atau WebP. Otomatis diperkecil sampai 2.000 piksel dan 1,5 MB.</p>
      {image?.missing && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(path, 'DELETE'))}>Hapus gambar</Button>}
    </>}
    <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" aria-label="Pilih gambar" onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ''; if (chosen) void store(chosen) }} />
  </section>
}

const STATUS: Record<PublicationStatus, { label: string; variant: 'secondary' | 'success' | 'destructive' | 'warning' }> = {
  queued: { label: 'Menunggu', variant: 'secondary' }, running: { label: 'Berjalan', variant: 'secondary' }, sent: { label: 'Terkirim', variant: 'success' },
  failed: { label: 'Gagal', variant: 'destructive' }, unknown: { label: 'Belum pasti', variant: 'warning' },
}

function Results({ article, onRetry }: { article: Article; onRetry: () => void }) {
  const failed = article.publications.filter(p => p.status === 'failed' && p.site_id !== null).length
  return <section className="rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 className="font-medium">Hasil kirim</h2>
      {failed > 0 && <Button variant="outline" size="sm" onClick={onRetry}><RotateCw />Kirim ulang ({failed})</Button>}
    </div>
    <div className="divide-y">{article.publications.map(publication => <Result key={publication.id} article={article} publication={publication} />)}</div>
  </section>
}

function Result({ article, publication: p }: { article: Article; publication: Publication }) {
  const [checking, setChecking] = useState(false)
  const { label, variant } = STATUS[p.status]
  async function check() {
    setChecking(true)
    try {
      const { status, message } = await request<Pick<Publication, 'status' | 'message'>>(`/api/articles/${article.id}/sites/${p.site_id}/check`, 'POST', {})
      if (status === 'sent') toast.success('Pos ditemukan di situs. Pengiriman berhasil.')
      else toast.error(message)
    } catch (error) { toast.error(failure(error)) } finally { setChecking(false) }
  }
  return <div className="space-y-2 px-4 py-3 text-sm sm:flex sm:items-start sm:gap-3 sm:space-y-0">
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {p.site_id === null ? <span className="font-medium break-words">{p.site_name}</span> : <Link className="font-medium break-words hover:text-primary" to={`/app/sites/${p.site_id}`}>{p.site_name}</Link>}
        <Badge variant={variant}>{p.status === 'running' && <LoaderCircle className="animate-spin" />}{label}</Badge>
      </div>
      <p className="text-xs break-words text-muted-foreground">{p.as === 'future' && p.at ? `Terjadwal ${formatDateTime(p.at)}` : SEND_AS[p.as]} · {p.categories.map(term => term.name).join(', ')} · {p.author.name}</p>
      {p.message && <p className={`text-xs break-words ${p.status === 'failed' ? 'text-destructive' : 'text-warning'}`}>{p.message}</p>}
    </div>
    {p.status === 'sent' && p.post_id !== null && <div className="flex flex-wrap gap-2">
      {p.link && <Button variant="ghost" size="sm" asChild><a href={p.link} target="_blank" rel="noopener noreferrer"><ExternalLink />Lihat pos</a></Button>}
      {p.site_id !== null && !p.message && <Button variant="outline" size="sm" onClick={() => void openAdmin({ id: p.site_id!, name: p.site_name }, p.post_id!)}><Pencil />Edit di WordPress</Button>}
    </div>}
    {p.status === 'unknown' && p.site_id !== null && <Button variant="outline" size="sm" disabled={checking} onClick={() => void check()}>{checking ? <LoaderCircle className="animate-spin" /> : <SearchCheck />}{checking ? 'Memeriksa…' : 'Periksa lagi'}</Button>}
  </div>
}

/** Sent: the results, and the text as it was sent. */
function SentView({ article, onSend }: { article: Article; onSend: (kind: 'send' | 'retry') => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const sending = articleState(article.publications) === 'sending'
  const count = (status: PublicationStatus) => article.publications.filter(p => p.status === status).length
  const summary = sending ? 'Sedang dikirim. Halaman ini boleh ditutup.'
    : `${([[count('sent'), 'situs terkirim'], [count('failed'), 'gagal'], [count('unknown'), 'belum pasti']] as const).filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(', ')}.`
  async function copy() {
    setBusy(true)
    try {
      const { id } = await request<{ id: number }>(`/api/articles/${article.id}/duplicate`, 'POST', {})
      toast.success('Salinan dibuat sebagai draf baru.')
      void navigate(`/app/articles/${id}`)
    } catch (error) { toast.error(failure(error)) } finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/articles', label: 'Tulisan' }} title={<span className="break-words">{titleOf(article)}</span>} description={summary} actions={<>
      <Button variant="outline" disabled={busy} onClick={() => void copy()}><Copy />Duplikat</Button>
      <Button disabled={sending} onClick={() => onSend('send')}><Send />Kirim ke situs lain</Button>
    </>} />
    <Results article={article} onRetry={() => onSend('retry')} />
    <p className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm"><Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span>Tulisan ini terkunci karena sudah dikirim. Untuk mengubah posnya, pakai <b>Edit di WordPress</b> di situs yang bersangkutan. Untuk menulis versi lain, pakai <b>Duplikat</b>.</span></p>
    <article className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      {article.image && !article.image.missing && <img src={imageUrl(article.id, article.image.sha256)} alt={article.alt} className="aspect-video w-full max-w-2xl rounded-md border object-cover" />}
      <RichView doc={article.doc} className="max-w-2xl" />
      {article.excerpt && <p className="text-sm break-words text-muted-foreground"><b>Ringkasan:</b> {article.excerpt}</p>}
      {article.tags.length > 0 && <div className="flex flex-wrap gap-1.5">{article.tags.map(name => <Badge key={name} variant="secondary" className="max-w-full"><span className="truncate">{name}</span></Badge>)}</div>}
    </article>
  </div>
}
