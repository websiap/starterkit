/** @jsxImportSource react */
// The full widget (docs/feedback/SPEC.md, "Inside the iframe"), loaded on the first open: tabs Beranda, Bantuan,
// Masukan, and Pesan. Every call is a visitor API call of this product (same origin: the iframe lives on the deploy's
// domain). While the panel is open and the visitor has a conversation, a WebSocket says which conversation changed;
// the thread then asks for the messages after the last `seq` it holds, so nothing is missed after a dropped socket.
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ArrowLeft, BookOpen, ChevronRight, ExternalLink, FileText, Globe, Home, Lightbulb, MessageCircle, RotateCcw, Search, Send, ThumbsDown, ThumbsUp, Users, X } from 'lucide-react'
import { Toaster, toast } from 'sonner'
import { MESSAGE_LIMITS, STATUS_LABELS, type AgentEvent, type MessageCard, type Article, type ArticleSummary, type Collection, type HelpHit, type Message, type PostDetail, type PostPage,
  type VisitorConversation, type VisitorThread } from '../contract'
import type { LiveEvent } from '../live'
import { renderMarkdown } from '../markdown'
import { STATUS_CLASSES, ago } from '../portal/format'
import { VisitorError, storedToken, visitorApi } from '../portal/visitor-api'
import { data, getState, rememberConversation, slug, standalone, subscribe, toParent } from './bridge'

const { product } = data
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } })
const get = <T,>(path: string) => visitorApi<T>(slug, path)

export function mount(root: HTMLElement) {
  createRoot(root).render(<QueryClientProvider client={queryClient}><Widget /><Toaster position="top-center" richColors /></QueryClientProvider>)
}

/** Why a write failed; "Masuk lewat aplikasi" when the product takes no guests. */
function failed(error: unknown) {
  if (error instanceof VisitorError && error.code === 'guests-off') {
    toast.error(`Masuk lewat aplikasi ${product.name} dulu.`, product.ssoLoginUrl
      ? { action: { label: 'Masuk', onClick: () => window.open(product.ssoLoginUrl, '_blank', 'noopener') } } : undefined)
    return
  }
  toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')
}

const newClientId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

type View =
  | { tab: 'home' }
  | { tab: 'help'; articleId?: number }
  | { tab: 'feedback'; compose?: boolean }
  | { tab: 'messages'; conversation?: number | 'new' }

function Widget() {
  const bridge = useSyncExternalStore(subscribe, getState)
  const [view, setView] = useState<View>({ tab: 'home' })
  const conversations = useQuery({
    queryKey: ['conversations', bridge.identity],
    queryFn: () => storedToken(slug) ? get<VisitorConversation[]>('/conversations') : Promise.resolve([]),
  })
  const unread = conversations.data?.reduce((sum, item) => sum + item.unread, 0) ?? 0
  const hasConversation = (conversations.data?.length ?? 0) > 0

  useEffect(() => { if (bridge.identity) { setView({ tab: 'home' }); void queryClient.invalidateQueries() } }, [bridge.identity])
  useEffect(() => {
    if (!conversations.data) return
    rememberConversation(hasConversation)
    toParent({ type: 'unread', count: unread })
  }, [conversations.data, hasConversation, unread])
  useLive(bridge.open && hasConversation)

  const tabs: { key: View['tab']; label: string; icon: typeof Home; badge?: number }[] = [
    { key: 'home', label: 'Beranda', icon: Home },
    { key: 'help', label: 'Bantuan', icon: BookOpen },
    { key: 'feedback', label: 'Masukan', icon: Lightbulb },
    { key: 'messages', label: 'Pesan', icon: MessageCircle, badge: unread },
  ]

  return <div className="flex h-full flex-col">
    <header className="flex items-center gap-3 px-4 py-3 text-white" style={{ background: product.color }}>
      {product.logo
        ? <img src={product.logo} alt="" className="size-8 rounded-md bg-white object-contain" />
        : <span aria-hidden="true" className="grid size-8 place-items-center rounded-md bg-white/20 font-bold">{product.name.slice(0, 1).toUpperCase()}</span>}
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{product.name}</h1>
      {!standalone && <button type="button" onClick={() => toParent({ type: 'close' })} aria-label="Tutup"
        className="grid size-9 place-items-center rounded-md hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"><X className="size-5" /></button>}
    </header>
    <main className="min-h-0 flex-1 overflow-y-auto">
      {view.tab === 'home' && <HomeView conversations={conversations.data ?? []} go={setView} />}
      {view.tab === 'help' && <HelpView articleId={view.articleId} go={setView} />}
      {view.tab === 'feedback' && <FeedbackView compose={view.compose ?? false} go={setView} />}
      {view.tab === 'messages' && <MessagesView conversation={view.conversation} conversations={conversations.data ?? []} loading={conversations.isPending} go={setView} />}
    </main>
    <nav aria-label="Menu widget" className="grid grid-cols-4 border-t bg-background">
      {tabs.map(({ key, label, icon: Icon, badge }) => <button key={key} type="button" onClick={() => setView({ tab: key } as View)}
        aria-current={view.tab === key ? 'page' : undefined}
        className="relative flex flex-col items-center gap-0.5 py-2 text-xs text-muted-foreground hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-primary">
        <Icon className="size-5" aria-hidden="true" />
        {label}
        {badge ? <span className="absolute right-[calc(50%-22px)] top-1 min-w-4 rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
          <span className="sr-only">, belum dibaca </span>{badge > 9 ? '9+' : badge}</span> : null}
      </button>)}
    </nav>
  </div>
}

// ---- Live updates ----

const PING_MS = 30_000
const MAX_DELAY_MS = 30_000

/** The widget's socket while the panel is open and the visitor has a conversation; reconnects with backoff. */
function useLive(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let socket: WebSocket | undefined
    let retry: number | undefined
    let ping: number | undefined
    let attempts = 0
    let connectedBefore = false
    const later = () => {
      if (stopped) return
      const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempts++) * (0.75 + Math.random() / 2)
      retry = window.setTimeout(() => void connect(), delay)
    }
    const connect = async () => {
      let ticket: string
      try { ticket = (await visitorApi<{ ticket: string }>(slug, '/live/ticket', 'POST')).ticket } catch { later(); return }
      if (stopped) return
      const url = new URL(`/api/feedback/v/${slug}/live?ticket=${encodeURIComponent(ticket)}`, location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => {
        attempts = 0
        if (connectedBefore) void queryClient.invalidateQueries()
        connectedBefore = true
        ping = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, PING_MS)
      }
      socket.onmessage = message => {
        if (message.data === 'pong') return
        try {
          const event = JSON.parse(String(message.data)) as LiveEvent
          if (event.t !== 'conversation') return
          void queryClient.invalidateQueries({ queryKey: ['conversations'] })
          void queryClient.invalidateQueries({ queryKey: ['thread', event.id] })
        } catch { /* not ours */ }
      }
      socket.onerror = () => socket?.close()
      socket.onclose = event => {
        window.clearInterval(ping)
        if (!stopped && event.code !== 4001) later()
      }
    }
    void connect()
    return () => {
      stopped = true
      window.clearTimeout(retry)
      window.clearInterval(ping)
      socket?.close()
    }
  }, [enabled])
}

// ---- Beranda ----

function HomeView({ conversations, go }: { conversations: VisitorConversation[]; go: (view: View) => void }) {
  const help = useQuery({ queryKey: ['help'], queryFn: () => get<{ collections: (Collection & { articles: ArticleSummary[] })[] }>('/articles') })
  const popular = help.data?.collections.flatMap(collection => collection.articles).slice(0, 5) ?? []
  const recent = conversations[0]
  return <div className="space-y-5 p-4">
    <section className="space-y-3">
      <h2 className="text-xl font-bold text-balance">{product.greeting}</h2>
      <button type="button" onClick={() => go({ tab: 'messages', conversation: 'new' })}
        className="flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left shadow-sm hover:bg-muted">
        <MessageCircle className="size-5 text-primary" aria-hidden="true" />
        <span className="flex-1"><span className="block font-semibold">Kirim pesan</span><span className="text-sm text-muted-foreground">Tim kami akan membalas di sini.</span></span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </button>
    </section>
    {recent && <section className="space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground">Percakapan terakhir</h3>
      <ConversationRow conversation={recent} onOpen={() => go({ tab: 'messages', conversation: recent.id })} />
    </section>}
    {popular.length > 0 && <section className="space-y-1">
      <h3 className="text-sm font-semibold text-muted-foreground">Artikel populer</h3>
      <ul className="divide-y rounded-xl border">
        {popular.map(article => <li key={article.id}>
          <button type="button" onClick={() => go({ tab: 'help', articleId: article.id })} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted">
            <span className="flex-1">{article.title}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
          </button>
        </li>)}
      </ul>
    </section>}
  </div>
}

// ---- Bantuan ----

function useDebounced<T>(value: T, ms: number): T {
  const [current, setCurrent] = useState(value)
  useEffect(() => { const timer = window.setTimeout(() => setCurrent(value), ms); return () => window.clearTimeout(timer) }, [value, ms])
  return current
}

function HelpView({ articleId, go }: { articleId?: number; go: (view: View) => void }) {
  const [query, setQuery] = useState('')
  const q = useDebounced(query.trim(), 250)
  const help = useQuery({ queryKey: ['help'], queryFn: () => get<{ collections: (Collection & { articles: ArticleSummary[] })[] }>('/articles'), enabled: !articleId })
  const hits = useQuery({ queryKey: ['help-search', q], queryFn: () => get<{ hits: HelpHit[] }>(`/articles?q=${encodeURIComponent(q)}`), enabled: Boolean(q) && !articleId })
  if (articleId) return <ArticleView id={articleId} onBack={() => go({ tab: 'help' })} />
  return <div className="space-y-4 p-4">
    <label className="relative block">
      <span className="sr-only">Cari artikel bantuan</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari jawaban…"
        className="h-11 w-full rounded-lg border bg-background pl-9 pr-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
    {q
      ? <ul className="space-y-2" aria-live="polite">
          {hits.data?.hits.map(hit => <li key={hit.article_id}>
            <button type="button" onClick={() => go({ tab: 'help', articleId: hit.article_id })} className="w-full rounded-lg border p-3 text-left hover:bg-muted">
              <span className="block font-semibold">{hit.title}</span>
              <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{hit.excerpt}</span>
            </button>
          </li>)}
          {hits.data?.hits.length === 0 && <li className="text-sm text-muted-foreground">Tidak ada artikel yang cocok. Coba kata lain, atau kirim pesan ke tim.</li>}
          {hits.isPending && <li className="text-sm text-muted-foreground">Mencari…</li>}
        </ul>
      : help.data?.collections.filter(collection => collection.articles.length > 0).map(collection => <section key={collection.id} className="space-y-1">
          <h2 className="text-sm font-semibold">{collection.name}</h2>
          <ul className="divide-y rounded-lg border">
            {collection.articles.map(article => <li key={article.id}>
              <button type="button" onClick={() => go({ tab: 'help', articleId: article.id })} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted">
                <span className="flex-1">{article.title}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>)}
          </ul>
        </section>)}
    {!q && help.data && help.data.collections.every(collection => collection.articles.length === 0) && <p className="text-sm text-muted-foreground">Belum ada artikel bantuan.</p>}
  </div>
}

function BackButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
    <ArrowLeft className="size-4" aria-hidden="true" />{children}
  </button>
}

function ArticleView({ id, onBack }: { id: number; onBack: () => void }) {
  const article = useQuery({ queryKey: ['article', id], queryFn: () => get<Article>(`/articles/${id}`) })
  const [helpful, setHelpful] = useState<boolean | null>(null)
  useEffect(() => { if (article.data) setHelpful(article.data.helpful) }, [article.data])
  async function answer(value: boolean) {
    try {
      await visitorApi(slug, `/articles/${id}/helpful`, 'POST', { helpful: value })
      setHelpful(value)
      toast.success('Terima kasih atas jawabanmu.')
    } catch (error) { failed(error) }
  }
  return <article className="space-y-4 p-4">
    <BackButton onClick={onBack}>Bantuan</BackButton>
    {article.error && <p className="text-destructive">{article.error.message}</p>}
    {article.data && <>
      <h2 className="text-xl font-bold text-balance">{article.data.title}</h2>
      <div className="fb-prose text-[15px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(article.data.body) }} />
      <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        <span className="font-medium">Apakah ini membantu?</span>
        {([[true, 'Ya', ThumbsUp], [false, 'Tidak', ThumbsDown]] as const).map(([value, label, Icon]) =>
          <button key={label} type="button" aria-pressed={helpful === value} onClick={() => void answer(value)}
            className="flex items-center gap-1 rounded-md border px-3 py-1.5 hover:bg-muted aria-pressed:border-primary aria-pressed:text-primary">
            <Icon className="size-4" aria-hidden="true" />{label}
          </button>)}
      </div>
      <a href={`/p/${slug}/bantuan/artikel/${article.data.slug}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-2">
        Buka di pusat bantuan<ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
    </>}
  </article>
}

// ---- Masukan ----

function FeedbackView({ compose, go }: { compose: boolean; go: (view: View) => void }) {
  const posts = useQuery({ queryKey: ['posts'], queryFn: () => get<PostPage>('/posts?sort=votes') })
  const [votes, setVotes] = useState<Record<number, { voted: boolean; vote_count: number }>>({})
  if (compose) return <NewPost onDone={() => go({ tab: 'feedback' })} />
  async function vote(id: number) {
    try {
      const result = await visitorApi<{ voted: boolean; vote_count: number }>(slug, `/posts/${id}/vote`, 'POST')
      setVotes(current => ({ ...current, [id]: result }))
    } catch (error) { failed(error) }
  }
  return <div className="space-y-3 p-4">
    <div className="flex items-center gap-2">
      <h2 className="flex-1 text-lg font-bold">Masukan</h2>
      {data.boards.length > 0 && <button type="button" onClick={() => go({ tab: 'feedback', compose: true })}
        className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">Kirim masukan</button>}
    </div>
    {posts.isPending && <p className="text-sm text-muted-foreground">Memuat…</p>}
    <ul className="space-y-2">
      {posts.data?.posts.map(post => {
        const state = votes[post.id] ?? { voted: post.voted, vote_count: post.vote_count }
        return <li key={post.id} className="flex gap-3 rounded-lg border p-3">
          <button type="button" aria-pressed={state.voted} aria-label={`Dukung, ${state.vote_count} suara`} onClick={() => void vote(post.id)}
            className="flex w-12 shrink-0 flex-col items-center justify-center rounded-md border py-1 text-sm font-semibold tabular-nums hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary">
            <span aria-hidden="true">▲</span>{state.vote_count}
          </button>
          <div className="min-w-0 flex-1">
            <a href={`/p/${slug}/masukan/${post.slug}`} target="_blank" rel="noopener" className="font-semibold hover:underline">{post.title}</a>
            <div className="mt-1 flex items-center gap-2 text-xs">
              <span className={`rounded px-1.5 py-0.5 font-medium ${STATUS_CLASSES[post.status]}`}>{STATUS_LABELS[post.status]}</span>
              <span className="text-muted-foreground">{post.comment_count} komentar</span>
            </div>
          </div>
        </li>
      })}
    </ul>
    {posts.data?.posts.length === 0 && <p className="text-sm text-muted-foreground">Belum ada masukan. Jadilah yang pertama.</p>}
    <a href={`/p/${slug}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-2">
      Lihat semua di portal<ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  </div>
}

function NewPost({ onDone }: { onDone: () => void }) {
  const [boardId, setBoardId] = useState(data.boards[0]?.id ?? 0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      await visitorApi<PostDetail>(slug, '/posts', 'POST', { boardId, title, body, source: 'widget' })
      toast.success('Masukan terkirim. Terima kasih!')
      void queryClient.invalidateQueries({ queryKey: ['posts'] })
      onDone()
    } catch (error) {
      if (error instanceof VisitorError && error.errors) setErrors(error.errors)
      else failed(error)
    } finally { setBusy(false) }
  }
  const field = 'w-full rounded-lg border bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return <form onSubmit={submit} className="space-y-4 p-4" aria-label="Kirim masukan">
    <BackButton onClick={onDone}>Masukan</BackButton>
    {data.boards.length > 1 && <label className="block space-y-1">
      <span className="text-sm font-medium">Papan</span>
      <select value={boardId} onChange={event => setBoardId(Number(event.target.value))} className={field}>
        {data.boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
      </select>
    </label>}
    <label className="block space-y-1">
      <span className="text-sm font-medium">Judul</span>
      <input value={title} onChange={event => setTitle(event.target.value)} required maxLength={120} className={field} aria-invalid={Boolean(errors.title)} placeholder="Singkat dan jelas" />
      {errors.title && <span className="text-sm text-destructive">{errors.title}</span>}
    </label>
    <label className="block space-y-1">
      <span className="text-sm font-medium">Detail <span className="font-normal text-muted-foreground">(opsional)</span></span>
      <textarea value={body} onChange={event => setBody(event.target.value)} rows={5} className={field} aria-invalid={Boolean(errors.body)} />
      {errors.body && <span className="text-sm text-destructive">{errors.body}</span>}
    </label>
    <button type="submit" disabled={busy} className="w-full rounded-lg bg-primary py-2.5 font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Mengirim…' : 'Kirim'}</button>
  </form>
}

// ---- Pesan ----

// The AI's answer while it streams, per conversation. It lives outside React so the stream a new conversation started
// reaches the thread it navigates to; `done` drops it and reads the thread again (the saved answer replaces it).
type Turn = { status: string; text: string; cards: MessageCard[] }
const turns = new Map<number, Turn>()
const turnListeners = new Set<() => void>()
const subscribeTurns = (listener: () => void) => { turnListeners.add(listener); return () => { turnListeners.delete(listener) } }

function turnEvent(id: number, event: AgentEvent) {
  const turn = turns.get(id) ?? { status: '', text: '', cards: [] }
  if (event.t === 'done') {
    turns.delete(id)
    void queryClient.invalidateQueries({ queryKey: ['thread', id] })
    void queryClient.invalidateQueries({ queryKey: ['conversations'] })
  } else if (event.t === 'status') turns.set(id, { ...turn, status: event.text })
  else if (event.t === 'delta') turns.set(id, { ...turn, status: '', text: turn.text + event.text })
  else if (event.t === 'card') turns.set(id, { ...turn, cards: [...turn.cards, event.card] })
  else return
  for (const listener of turnListeners) listener()
}

/** Events for a conversation whose id the first event brings: held until `attach`. */
function turnBinder() {
  let id: number | null = null
  const held: AgentEvent[] = []
  return {
    onEvent: (event: AgentEvent) => { if (id === null) held.push(event); else turnEvent(id, event) },
    attach: (value: number) => { id = value; for (const event of held.splice(0)) turnEvent(value, event) },
  }
}

const useTurn = (id: number) => useSyncExternalStore(subscribeTurns, () => turns.get(id))

function ConversationRow({ conversation, onOpen }: { conversation: VisitorConversation; onOpen: () => void }) {
  const last = conversation.last_message
  return <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 rounded-xl border p-3 text-left hover:bg-muted">
    <MessageCircle className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline gap-2">
        <span className={`min-w-0 flex-1 truncate ${conversation.unread ? 'font-bold' : 'font-medium'}`}>{conversation.subject}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{ago(conversation.last_message_at)}</span>
      </span>
      {last && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{last.role === 'visitor' ? 'Kamu: ' : ''}{last.body}</span>}
    </span>
    {conversation.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold leading-5 text-primary-foreground">{conversation.unread}<span className="sr-only"> belum dibaca</span></span>}
  </button>
}

function MessagesView({ conversation, conversations, loading, go }: { conversation?: number | 'new'; conversations: VisitorConversation[]; loading: boolean; go: (view: View) => void }) {
  if (conversation === 'new') return <NewConversation onStarted={id => go({ tab: 'messages', conversation: id })} onBack={() => go({ tab: 'messages' })} />
  if (conversation) return <Thread id={conversation} onBack={() => go({ tab: 'messages' })} onArticle={articleId => go({ tab: 'help', articleId })} />
  return <div className="space-y-3 p-4">
    <div className="flex items-center gap-2">
      <h2 className="flex-1 text-lg font-bold">Pesan</h2>
      <button type="button" onClick={() => go({ tab: 'messages', conversation: 'new' })}
        className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">Pesan baru</button>
    </div>
    {loading && <p className="text-sm text-muted-foreground">Memuat…</p>}
    <ul className="space-y-2">{conversations.map(item => <li key={item.id}><ConversationRow conversation={item} onOpen={() => go({ tab: 'messages', conversation: item.id })} /></li>)}</ul>
    {!loading && conversations.length === 0 && <p className="text-sm text-muted-foreground">Belum ada percakapan. Tim kami siap membantu.</p>}
  </div>
}

function Composer({ onSend, busy, autoFocus }: { onSend: (body: string) => Promise<boolean>; busy?: boolean; autoFocus?: boolean }) {
  const [body, setBody] = useState('')
  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = body.trim()
    if (!text) return
    setBody('')
    if (!await onSend(text)) setBody(text)
  }
  return <form onSubmit={submit} className="flex items-end gap-2 border-t bg-background p-3">
    <label className="sr-only" htmlFor="fw-message">Pesan</label>
    <textarea id="fw-message" value={body} onChange={event => setBody(event.target.value)} rows={1} maxLength={MESSAGE_LIMITS.body} autoFocus={autoFocus}
      onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit() } }}
      placeholder="Tulis pesan…" className="max-h-32 min-h-11 flex-1 resize-none rounded-lg border bg-background px-3 py-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    <button type="submit" disabled={busy || !body.trim()} aria-label="Kirim"
      className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-5" aria-hidden="true" /></button>
  </form>
}

function NewConversation({ onStarted, onBack }: { onStarted: (id: number) => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false)
  async function send(body: string) {
    setBusy(true)
    const page = getState().page
    const binder = turnBinder()
    try {
      const thread = await visitorApi<VisitorThread>(slug, '/conversations', 'POST', { body, clientId: newClientId(), pageUrl: page?.url ?? null, pageTitle: page?.title ?? null }, binder.onEvent)
      binder.attach(thread.conversation.id)
      rememberConversation(true)
      queryClient.setQueryData(['thread', thread.conversation.id], thread)
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      onStarted(thread.conversation.id)
      return true
    } catch (error) {
      failed(error)
      return false
    } finally { setBusy(false) }
  }
  return <div className="flex h-full flex-col">
    <div className="flex-1 space-y-3 p-4">
      <BackButton onClick={onBack}>Pesan</BackButton>
      <p className="rounded-xl bg-muted p-3 text-sm">{product.greeting} {product.assistant
        ? `Tulis pertanyaan atau kendalamu. ${product.assistant} (AI) menjawab dulu; tim kami siap jika perlu.`
        : 'Tulis pertanyaan atau kendalamu; tim kami akan membalas di sini.'}</p>
    </div>
    <Composer onSend={send} busy={busy} autoFocus />
  </div>
}

type Pending = { clientId: string; body: string; failed: boolean }

function Thread({ id, onBack, onArticle }: { id: number; onBack: () => void; onArticle: (id: number) => void }) {
  const [messages, setMessages] = useState<Message[]>([])
  const turn = useTurn(id)
  const [handingOff, setHandingOff] = useState(false)
  const [pending, setPending] = useState<Pending[]>([])
  const last = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)
  const thread = useQuery({ queryKey: ['thread', id], queryFn: () => get<VisitorThread>(`/conversations/${id}?after=${last.current}`), staleTime: 0 })
  const open = useSyncExternalStore(subscribe, () => getState().open)

  useEffect(() => {
    const fresh = thread.data?.messages ?? []
    if (!fresh.length) return
    setMessages(current => {
      const known = new Set(current.map(message => message.seq))
      return [...current, ...fresh.filter(message => !known.has(message.seq))].sort((a, b) => a.seq - b.seq)
    })
    last.current = Math.max(last.current, ...fresh.map(message => message.seq))
  }, [thread.data])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages.length, pending.length, turn?.text.length, turn?.cards.length])
  // Mark read while the visitor looks at it.
  const unread = thread.data?.conversation.unread ?? 0
  useEffect(() => {
    if (!open || !unread || !last.current) return
    void visitorApi(slug, `/conversations/${id}/read`, 'POST', { seq: last.current })
      .then(() => queryClient.invalidateQueries({ queryKey: ['conversations'] })).catch(() => {})
  }, [open, unread, id, messages.length])

  async function deliver(item: Pending): Promise<boolean> {
    try {
      const saved = await visitorApi<Message>(slug, `/conversations/${id}/messages`, 'POST', { body: item.body, clientId: item.clientId }, event => turnEvent(id, event))
      setPending(current => current.filter(entry => entry.clientId !== item.clientId))
      setMessages(current => current.some(message => message.seq === saved.seq) ? current : [...current, saved].sort((a, b) => a.seq - b.seq))
      void queryClient.invalidateQueries({ queryKey: ['thread', id] })
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      return true
    } catch (error) {
      setPending(current => current.map(entry => entry.clientId === item.clientId ? { ...entry, failed: true } : entry))
      failed(error)
      return false
    }
  }
  async function handoff() {
    setHandingOff(true)
    try {
      await visitorApi(slug, `/conversations/${id}/handoff`, 'POST')
      void queryClient.invalidateQueries({ queryKey: ['thread', id] })
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
    } catch (error) { failed(error) } finally { setHandingOff(false) }
  }
  async function send(body: string) {
    const item = { clientId: newClientId(), body, failed: false }
    setPending(current => [...current, item])
    void deliver(item)
    return true
  }

  return <div className="flex h-full flex-col">
    <div className="flex items-center gap-2 border-b px-4 py-2">
      <BackButton onClick={onBack}>Pesan</BackButton>
      <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground">{thread.data?.conversation.subject}</span>
    </div>
    <ol className="flex-1 space-y-2 overflow-y-auto p-4" aria-live="polite" aria-label="Pesan">
      {thread.error && <li className="text-destructive">{thread.error.message}</li>}
      {messages.map(message => <MessageBubble key={message.seq} message={message} onArticle={onArticle} />)}
      {pending.map(item => <li key={item.clientId} className="ml-auto max-w-[85%] space-y-1 text-right">
        <p className="inline-block whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary/70 px-3 py-2 text-left text-primary-foreground">{item.body}</p>
        <p className="text-xs text-muted-foreground">
          {item.failed
            ? <button type="button" onClick={() => { setPending(current => current.map(entry => entry.clientId === item.clientId ? { ...entry, failed: false } : entry)); void deliver(item) }}
                className="inline-flex items-center gap-1 text-destructive underline"><RotateCcw className="size-3" aria-hidden="true" />Gagal terkirim. Coba lagi</button>
            : 'Mengirim…'}
        </p>
      </li>)}
      {turn && <TurnBubble turn={turn} onArticle={onArticle} />}
      <div ref={bottom} />
    </ol>
    {thread.data?.conversation.status === 'ai' && !turn && <div className="border-t px-3 pt-2">
      <button type="button" onClick={() => void handoff()} disabled={handingOff}
        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"><Users className="size-4" aria-hidden="true" />Bicara dengan tim</button>
    </div>}
    <Composer onSend={send} busy={!!turn} />
  </div>
}

function MessageBubble({ message, onArticle }: { message: Message; onArticle: (id: number) => void }) {
  if (message.role === 'system') return <li className="py-1 text-center text-xs text-muted-foreground">{message.body}</li>
  const mine = message.role === 'visitor'
  const who = message.role === 'ai' ? `${product.assistant ?? 'Asisten'} · AI` : message.role === 'staff' ? `${message.author ?? 'Tim'} · Tim` : null
  return <li className={`max-w-[85%] space-y-0.5 ${mine ? 'ml-auto text-right' : ''}`}>
    {who && <p className="text-xs font-medium text-muted-foreground">{who}</p>}
    {message.role === 'ai'
      ? <div className="fb-prose inline-block max-w-full rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-left text-[15px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(message.body) }} />
      : <p className={`inline-block max-w-full whitespace-pre-wrap px-3 py-2 text-left ${mine ? 'rounded-2xl rounded-br-md bg-primary text-primary-foreground' : 'rounded-2xl rounded-bl-md bg-muted'}`}>{message.body}</p>}
    <Cards cards={message.cards} onArticle={onArticle} />
    <p className="text-[11px] text-muted-foreground">{ago(message.created_at)}</p>
  </li>
}

/** The AI's answer while it streams: what it is doing, then the text as it comes. */
function TurnBubble({ turn, onArticle }: { turn: Turn; onArticle: (id: number) => void }) {
  return <li className="max-w-[85%] space-y-0.5">
    <p className="text-xs font-medium text-muted-foreground">{product.assistant ?? 'Asisten'} · AI</p>
    {turn.text
      ? <div className="fb-prose inline-block max-w-full rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-[15px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(turn.text) }} />
      : <p className="inline-flex items-center gap-1 rounded-2xl rounded-bl-md bg-muted px-3 py-3" aria-label="Asisten sedang mengetik">
          {[0, 150, 300].map(delay => <span key={delay} className="size-1.5 animate-bounce rounded-full bg-foreground/50" style={{ animationDelay: `${delay}ms` }} />)}
        </p>}
    {turn.status && <p role="status" className="text-xs text-muted-foreground">{turn.status}</p>}
    <Cards cards={turn.cards} onArticle={onArticle} />
  </li>
}

/** Sources (help articles, opened in Bantuan; website pages, opened in a new tab) and feedback posts (opened on the portal) under an AI message. */
function Cards({ cards, onArticle }: { cards: MessageCard[]; onArticle: (id: number) => void }) {
  if (!cards.length) return null
  const sources = cards.filter(card => card.type === 'source')
  const pages = cards.filter(card => card.type === 'page')
  const posts = cards.filter(card => card.type === 'post')
  const verb = { created: 'Tercatat', voted: 'Didukung', commented: 'Ditambahkan' } as const
  return <div className="space-y-1.5 pt-1 text-left">
    {sources.length + pages.length > 0 && <p className="text-xs text-muted-foreground">Sumber:</p>}
    {sources.map(card => <button key={`s${card.article_id}`} type="button" onClick={() => onArticle(card.article_id)}
      className="flex w-full items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-left text-sm hover:bg-muted">
      <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{card.title}</span>
    </button>)}
    {pages.map(card => <a key={`w${card.page_id}`} href={card.url} target="_blank" rel="noreferrer"
      className="flex w-full items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-left text-sm hover:bg-muted">
      <Globe className="size-4 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{card.title}</span>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </a>)}
    {posts.map(card => <a key={`p${card.post_id}${card.action}`} href={`/p/${slug}/masukan/${card.slug}`} target="_blank" rel="noreferrer"
      className="flex w-full items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-sm hover:bg-muted">
      <Lightbulb className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">{verb[card.action]} · {STATUS_LABELS[card.status]}</span><span className="block truncate">{card.title}</span></span>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </a>)}
  </div>
}
