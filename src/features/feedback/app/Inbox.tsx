/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { AlarmClock, ArrowLeft, BookOpen, Bot, CheckCircle2, ExternalLink, FileText, Globe, Hand, Inbox as InboxIcon, Lightbulb, Plus, RotateCcw, Search, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CONVERSATION_LABELS, INBOX_FILTERS, MESSAGE_LIMITS, type HelpHit, type InboxFilter, type InboxItem, type InboxPage, type InboxThread, type Message,
  type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { date, queryClient, request, type Workspace } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { ago } from '../portal/format'
import { useProducts, workspacePath } from './current-product'
import { useInboxCounts } from './live'
import { ProductMark } from './ProductMark'
import { StatusBadge } from './Posts'

const FILTER_LABELS: Record<InboxFilter, string> = { open: 'Perlu dibalas', ai: 'Ditangani AI', snoozed: 'Ditunda', closed: 'Selesai', all: 'Semua' }
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** `/app`, the staff landing page: the Inbox of every product (or one), with the thread and the visitor beside it. */
export default function Inbox() {
  const { user } = useOutletContext<Workspace>()
  const { data: products } = useProducts()
  if (!products) return <p role="status">Memuat…</p>
  if (products.length === 0) {
    return user.role === 'admin'
      ? <EmptyState icon={Plus} title="Buat produk pertama" description="Produk punya portal masukan, pusat bantuan, dan widget sendiri."
          action={<Button asChild><Link to="/app/produk?baru=1">Buat produk</Link></Button>} />
      : <EmptyState icon={InboxIcon} title="Belum ada produk" description="Pengelola belum membuat produk. Hubungi Pengelola tim." />
  }
  return <InboxOf products={products} />
}

function useParam(name: string): [string, (value: string, replace?: boolean) => void] {
  const [params, setParams] = useSearchParams()
  return [params.get(name) ?? '', (value, replace = false) => setParams(current => {
    const next = new URLSearchParams(current)
    if (value) next.set(name, value); else next.delete(name)
    return next
  }, { replace })]
}

function InboxOf({ products }: { products: ProductSummary[] }) {
  const [productSlug, setProduct] = useParam('produk')
  const [rawFilter, setFilter] = useParam('filter')
  const [q, setQ] = useParam('q')
  const [selected, select] = useParam('percakapan')
  const [search, setSearch] = useState(q)
  useEffect(() => {
    const timer = setTimeout(() => { if (search !== q) setQ(search, true) }, 300)
    return () => clearTimeout(timer)
  }, [search])
  const filter = (INBOX_FILTERS as readonly string[]).includes(rawFilter) ? rawFilter as InboxFilter : 'open'
  const product = products.find(item => item.slug === productSlug) ?? null
  const counts = useInboxCounts().data
  const query = new URLSearchParams({ filter })
  if (product) query.set('productId', String(product.id))
  if (q) query.set('q', q)
  const base = `/api/feedback/inbox?${query}`
  const list = useInfiniteQuery({
    queryKey: [base],
    queryFn: ({ pageParam }) => request<InboxPage>(pageParam ? `${base}&cursor=${encodeURIComponent(pageParam)}` : base),
    initialPageParam: '',
    getNextPageParam: last => last.next ?? undefined,
  })
  const items = list.data?.pages.flatMap(page => page.items) ?? []
  const byId = new Map(products.map(item => [item.id, item]))
  const id = Number(selected) || null

  // The app's <main> grows with its widest content: `contain` keeps long names and unbroken text from widening the page.
  return <div className="-mx-5 -mb-12 -mt-5 flex [contain:inline-size] break-words h-[calc(100dvh-3.5rem)] min-h-0 md:-m-8">
    <section aria-label="Daftar percakapan" className={cn('flex w-full min-w-0 flex-col border-r lg:w-[340px] lg:shrink-0', id && 'hidden lg:flex')}>
      <div className="space-y-3 border-b p-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Produk">
          <Chip active={!product} onClick={() => setProduct('')}>Semua produk{counts?.total ? ` · ${counts.total}` : ''}</Chip>
          {products.map(item => <Chip key={item.id} active={product?.id === item.id} onClick={() => setProduct(item.slug)}>
            <ProductMark product={item} className="size-4 text-[9px]" /><span className="min-w-0 truncate">{item.name}</span>{counts?.products[item.id] ? ` · ${counts.products[item.id]}` : ''}
          </Chip>)}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari subjek atau pengguna" aria-label="Cari percakapan" className="pl-8" />
        </div>
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Status">
          {INBOX_FILTERS.map(key => <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key === 'open' ? '' : key)}
            className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted aria-selected:bg-muted aria-selected:text-foreground">{FILTER_LABELS[key]}</button>)}
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {list.isPending && <li className="p-4 text-sm text-muted-foreground">Memuat…</li>}
        {list.error && <li className="p-4 text-sm text-destructive">{list.error.message}</li>}
        {items.map(item => <li key={item.id}>
          <ConversationRow item={item} product={byId.get(item.product_id)} active={item.id === id} onOpen={() => select(String(item.id))} />
        </li>)}
        {list.data && items.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">
          {filter === 'open' && !q ? 'Semua sudah dibalas.' : 'Tidak ada percakapan.'}
        </li>}
        {list.hasNextPage && <li className="p-3"><Button variant="outline" className="w-full" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Muat lagi</Button></li>}
      </ul>
    </section>
    {id
      ? <ThreadPane key={id} id={id} products={byId} onBack={() => select('')} />
      : <div className="hidden flex-1 items-center justify-center lg:flex"><EmptyState icon={InboxIcon} title="Pilih percakapan" description="Percakapan dari widget semua produk muncul di sini." /></div>}
  </div>
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick}
    className="flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary">{children}</button>
}

function ProductChip({ product }: { product?: ProductSummary }) {
  if (!product) return null
  return <span className="max-w-40 shrink-0 truncate rounded-full px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${product.color} 14%, transparent)`, color: product.color }}>
    {product.name}
  </span>
}

function ConversationRow({ item, product, active, onOpen }: { item: InboxItem; product?: ProductSummary; active: boolean; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} aria-current={active ? 'true' : undefined}
    className="flex w-full flex-col gap-1 border-b px-3 py-2.5 text-left hover:bg-muted/60 aria-[current=true]:bg-muted">
    <span className="flex items-center gap-2">
      {item.unread && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Belum dibaca" />}
      <span className={cn('min-w-0 flex-1 truncate text-sm', item.unread ? 'font-bold' : 'font-medium')}>{item.visitor.name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{ago(item.last_message_at)}</span>
    </span>
    <span className="truncate text-sm">{item.subject}</span>
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{item.excerpt}</span>
      <ProductChip product={product} />
    </span>
  </button>
}

// ---- Thread ----

type Pending = { clientId: string; body: string; internal: boolean; failed: boolean }
const newClientId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')

function ThreadPane({ id, products, onBack }: { id: number; products: Map<number, ProductSummary>; onBack: () => void }) {
  const thread = useQuery<InboxThread>({ queryKey: [`/api/feedback/conversations/${id}`] })
  const [pending, setPending] = useState<Pending[]>([])
  const [closing, setClosing] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const data = thread.data
  const product = data ? products.get(data.product_id) : undefined

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [data?.messages.length, pending.length])
  // Opening a thread marks it read for the whole team.
  useEffect(() => {
    if (data?.unread) void request(`/api/feedback/conversations/${id}/read`, 'POST').catch(() => {})
  }, [data?.unread, data?.last_seq, id])

  async function deliver(item: Pending) {
    try {
      await request<Message>(`/api/feedback/conversations/${id}/messages`, 'POST', { body: item.body, clientId: item.clientId, internal: item.internal })
      await queryClient.invalidateQueries({ queryKey: [`/api/feedback/conversations/${id}`] })
      setPending(current => current.filter(entry => entry.clientId !== item.clientId))
    } catch (error) {
      setPending(current => current.map(entry => entry.clientId === item.clientId ? { ...entry, failed: true } : entry))
      failed(error)
    }
  }
  function send(body: string, internal: boolean) {
    const item = { clientId: newClientId(), body, internal, failed: false }
    setPending(current => [...current, item])
    void deliver(item)
  }
  async function takeover() {
    try {
      const result = await request<{ pending: boolean }>(`/api/feedback/conversations/${id}/takeover`, 'POST')
      toast.success(result.pending ? 'Menunggu asisten selesai menjawab…' : 'Percakapan ini sekarang milikmu.')
    } catch (error) { failed(error) }
  }
  async function snooze(until: number) {
    try {
      await request(`/api/feedback/conversations/${id}/snooze`, 'POST', { until })
      toast.success(`Ditunda sampai ${time.format(new Date(until))}.`)
    } catch (error) { failed(error) }
  }

  if (thread.error) return <div className="flex-1 p-6"><Button variant="ghost" onClick={onBack} className="lg:hidden"><ArrowLeft />Kembali</Button><p className="text-destructive">{thread.error.message}</p></div>
  if (!data) return <div className="flex-1 p-6 text-muted-foreground" role="status">Memuat…</div>
  const shown = new Set(data.messages.map(message => message.client_id))

  return <>
    <section aria-label="Percakapan" className="flex min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <Button variant="ghost" size="icon" onClick={onBack} className="lg:hidden" aria-label="Kembali ke daftar"><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{data.subject || 'Tanpa subjek'}</h2>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ProductChip product={product} />
            <span>{CONVERSATION_LABELS[data.status]}{data.status === 'snoozed' && data.snooze_until ? ` sampai ${time.format(new Date(data.snooze_until))}` : ''}</span>
          </p>
        </div>
        {data.status !== 'closed' && data.status !== 'ai' && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><AlarmClock />Tunda</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {snoozeChoices().map(choice => <DropdownMenuItem key={choice.label} onSelect={() => void snooze(choice.until)}>{choice.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
        {data.status !== 'closed' && <Button variant="outline" size="sm" onClick={() => setClosing(true)}><CheckCircle2 />Selesai</Button>}
      </header>
      <ol className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-label="Pesan" aria-live="polite">
        {data.messages.map(message => <StaffMessage key={message.id} message={message} visitor={data.visitor.name} productSlug={product?.slug} />)}
        {pending.filter(item => !shown.has(item.clientId)).map(item => <li key={item.clientId} className={cn('ml-auto max-w-[80%] space-y-1 text-right', item.failed && 'opacity-90')}>
          <p className={cn('inline-block max-w-full whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm opacity-70', item.internal ? 'border border-amber-300 bg-amber-50 text-amber-950' : 'bg-primary text-primary-foreground')}>{item.body}</p>
          <p className="text-xs text-muted-foreground">
            {item.failed
              ? <button type="button" className="inline-flex items-center gap-1 text-destructive underline"
                  onClick={() => { setPending(current => current.map(entry => entry.clientId === item.clientId ? { ...entry, failed: false } : entry)); void deliver(item) }}>
                  <RotateCcw className="size-3" aria-hidden="true" />Gagal terkirim. Coba lagi</button>
              : 'Mengirim…'}
          </p>
        </li>)}
        <div ref={bottom} />
      </ol>
      {data.status === 'open' && data.handoff_reason && <p className="border-t bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        {handoffLabel(data.handoff_reason)}{data.handoff_rule ? ` · aturan “${data.handoff_rule}”` : ''}</p>}
      {data.status === 'ai'
        ? <div className="flex flex-wrap items-center gap-3 border-t p-4 text-sm">
            <Bot className="size-5 text-muted-foreground" aria-hidden="true" />
            <p className="flex-1 text-muted-foreground">{data.takeover_pending ? 'Menunggu asisten selesai menjawab, lalu percakapan ini milikmu.' : 'Percakapan ini ditangani asisten AI. Ambil alih untuk membalas sendiri.'}</p>
            <Button size="sm" disabled={data.takeover_pending} onClick={() => void takeover()}><Hand />Ambil alih</Button>
          </div>
        : <Composer key={id} productSlug={product?.slug} productId={data.product_id} onSend={send} />}
      <ConfirmDialog open={closing} onOpenChange={setClosing} confirmLabel="Selesai" title="Tandai percakapan selesai?"
        description="Percakapan pindah ke Selesai. Jika pengguna menulis lagi, percakapan terbuka kembali."
        onConfirm={async () => { await request(`/api/feedback/conversations/${id}/close`, 'POST'); toast.success('Percakapan selesai.') }} />
    </section>
    <VisitorPanel thread={data} product={product} />
  </>
}

/** 1 hour, tomorrow 09:00, and next Monday 09:00, in the browser's time zone. */
function snoozeChoices(now = new Date()) {
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(9, 0, 0, 0)
  const monday = new Date(now); monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7)); monday.setHours(9, 0, 0, 0)
  return [
    { label: '1 jam', until: now.getTime() + 60 * 60 * 1000 },
    { label: 'Besok 09.00', until: tomorrow.getTime() },
    { label: 'Minggu depan (Senin 09.00)', until: monday.getTime() },
  ]
}

function handoffLabel(reason: string) {
  if (reason === 'takeover') return 'Diambil alih dari asisten'
  if (reason === 'visitor') return 'Pengguna minta bicara dengan tim'
  if (reason === 'ai_error') return 'Asisten gagal menjawab'
  return `Diteruskan asisten: ${reason}`
}

function StaffMessage({ message, visitor, productSlug }: { message: Message; visitor: string; productSlug?: string }) {
  if (message.role === 'system') return <li className="text-center text-xs text-muted-foreground">{message.body}</li>
  const mine = message.role === 'staff' || message.role === 'note'
  const who = message.role === 'visitor' ? visitor : message.role === 'ai' ? 'Asisten AI' : message.role === 'note' ? `${message.author} · catatan internal` : message.author
  return <li className={cn('max-w-[80%] space-y-1', mine && 'ml-auto text-right')}>
    <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{who}</span> · <time dateTime={new Date(message.created_at).toISOString()}>{time.format(new Date(message.created_at))}</time></p>
    <p className={cn('inline-block max-w-full whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm',
      message.role === 'note' ? 'border border-amber-300 bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100'
        : message.role === 'staff' ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{message.body}</p>
    {message.cards.length > 0 && <ul className="space-y-1 text-xs">{message.cards.map(card => card.type === 'source'
      ? <li key={`s${card.article_id}`}><a href={`/p/${productSlug}/bantuan/artikel/${card.slug}`} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline">
          <FileText className="size-3.5" aria-hidden="true" /><span className="min-w-0">Sumber: {card.title}</span></a></li>
      : card.type === 'page'
      ? <li key={`w${card.page_id}`}><a href={card.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline">
          <Globe className="size-3.5" aria-hidden="true" /><span className="min-w-0">Sumber: {card.title}</span></a></li>
      : <li key={`p${card.post_id}${card.action}`}><Link to={`${workspacePath(productSlug ?? '', 'masukan')}?view=${card.post_id}`} className="inline-flex max-w-full items-center gap-1 underline-offset-2 hover:underline">
          <Lightbulb className="size-3.5" aria-hidden="true" /><span className="min-w-0">{{ created: 'Membuat', voted: 'Mendukung', commented: 'Mengomentari' }[card.action]} masukan: {card.title}</span></Link></li>)}</ul>}
  </li>
}

function Composer({ productSlug, productId, onSend }: { productSlug?: string; productId: number; onSend: (body: string, internal: boolean) => void }) {
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = body.trim()
    if (!text) return
    onSend(text, internal)
    setBody('')
  }
  function insert(text: string) {
    const element = field.current
    const at = element?.selectionStart ?? body.length
    setBody(body.slice(0, at) + text + body.slice(element?.selectionEnd ?? at))
    requestAnimationFrame(() => element?.focus())
  }
  return <form onSubmit={submit} className={cn('space-y-2 border-t p-3', internal && 'bg-amber-50/60 dark:bg-amber-950/20')} aria-label="Balas">
    <div className="flex items-center gap-1" role="tablist" aria-label="Jenis pesan">
      {([[false, 'Balas'], [true, 'Catatan internal']] as const).map(([value, label]) =>
        <button key={label} type="button" role="tab" aria-selected={internal === value} onClick={() => setInternal(value)}
          className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground aria-selected:bg-muted aria-selected:text-foreground">{label}</button>)}
      {productSlug && <ArticlePicker productId={productId} productSlug={productSlug} onPick={insert} />}
    </div>
    <textarea ref={field} value={body} onChange={event => setBody(event.target.value)} rows={3} maxLength={MESSAGE_LIMITS.body}
      aria-label={internal ? 'Catatan internal' : 'Balasan'} placeholder={internal ? 'Hanya terlihat oleh tim' : 'Tulis balasan… (Ctrl+Enter untuk kirim)'}
      onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit() } }}
      className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    <div className="flex items-center justify-end gap-2">
      {internal && <span className="mr-auto text-xs text-amber-800 dark:text-amber-200">Tidak terlihat oleh pengguna.</span>}
      <Button type="submit" size="sm" disabled={!body.trim()}><Send />{internal ? 'Simpan catatan' : 'Kirim'}</Button>
    </div>
  </form>
}

function ArticlePicker({ productId, productSlug, onPick }: { productId: number; productSlug: string; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const hits = useQuery<{ hits: HelpHit[] }>({ queryKey: [`/api/feedback/help?productId=${productId}&q=${encodeURIComponent(q.trim())}`], enabled: open && q.trim().length > 1 })
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button type="button" variant="ghost" size="sm" className="ml-auto h-7 text-xs"><BookOpen />Sisipkan artikel</Button></PopoverTrigger>
    <PopoverContent align="end" className="w-80 space-y-2">
      <Input autoFocus value={q} onChange={event => setQ(event.target.value)} placeholder="Cari artikel" aria-label="Cari artikel bantuan" />
      <ul className="max-h-64 overflow-y-auto">
        {hits.data?.hits.map(hit => <li key={hit.article_id}>
          <button type="button" className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => {
            onPick(`[${hit.title}](${location.origin}/p/${productSlug}/bantuan/artikel/${hit.slug})`)
            setOpen(false)
          }}>{hit.title}</button>
        </li>)}
        {hits.data?.hits.length === 0 && <li className="px-2 py-1.5 text-sm text-muted-foreground">Tidak ditemukan.</li>}
      </ul>
    </PopoverContent>
  </Popover>
}

// ---- Visitor panel ----

function VisitorPanel({ thread, product }: { thread: InboxThread; product?: ProductSummary }) {
  const { user } = useOutletContext<Workspace>()
  const [, select] = useParam('percakapan')
  const [removing, setRemoving] = useState(false)
  const visitor = thread.visitor_panel
  const others = visitor.conversations.filter(item => item.id !== thread.id)
  return <aside aria-label="Pengguna" className="hidden w-[280px] shrink-0 space-y-5 overflow-y-auto border-l p-4 text-sm xl:block">
    <div className="space-y-1">
      <h3 className="text-base font-semibold">{visitor.name}</h3>
      {visitor.email && <p className="break-all text-muted-foreground">{visitor.email}</p>}
      <p className="text-xs text-muted-foreground">{visitor.kind === 'sso' ? `Masuk lewat SSO · ${visitor.external_id}` : 'Tamu (belum masuk)'}</p>
    </div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      <dt className="text-muted-foreground">Pertama terlihat</dt><dd>{date.format(new Date(visitor.created_at))}</dd>
      <dt className="text-muted-foreground">Terakhir aktif</dt><dd>{ago(visitor.last_seen_at)}</dd>
      {thread.page_url && <><dt className="text-muted-foreground">Halaman</dt>
        <dd className="min-w-0"><a href={thread.page_url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 underline underline-offset-2">
          <span className="truncate">{thread.page_title || thread.page_url}</span><ExternalLink className="size-3 shrink-0" aria-hidden="true" /></a></dd></>}
    </dl>
    {others.length > 0 && <section className="space-y-1">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Percakapan lain</h4>
      <ul>{others.map(item => <li key={item.id}>
        <button type="button" onClick={() => select(String(item.id))} className="w-full truncate rounded px-1 py-0.5 text-left hover:bg-muted">{item.subject || 'Tanpa subjek'}</button>
      </li>)}</ul>
    </section>}
    {visitor.posts.length > 0 && <section className="space-y-1">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Masukan</h4>
      <ul className="space-y-1">{visitor.posts.map(post => <li key={post.id} className="flex items-center gap-2">
        <Link to={`${workspacePath(product?.slug ?? '', 'masukan')}?view=${post.id}`} className="min-w-0 flex-1 truncate hover:underline">{post.title}</Link>
        <StatusBadge status={post.status} />
      </li>)}</ul>
    </section>}
    {visitor.votes.length > 0 && <section className="space-y-1">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dukungan</h4>
      <ul className="space-y-1">{visitor.votes.map(post => <li key={post.id} className="truncate">{post.title}</li>)}</ul>
    </section>}
    {user.role === 'admin' && <>
      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(true)}><Trash2 />Hapus data pengguna</Button>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} destructive confirmLabel="Hapus" title={`Hapus data ${visitor.name}?`}
        description="Percakapan, pesan, dan dukungan pengguna ini dihapus permanen. Masukan dan komentarnya tetap ada tanpa nama (Pengguna dihapus)."
        onConfirm={async () => {
          await request(`/api/admin/feedback/visitors/${visitor.id}?productId=${thread.product_id}`, 'DELETE')
          toast.success('Data pengguna dihapus.')
          select('')
        }} />
    </>}
  </aside>
}
