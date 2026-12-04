/** @jsxImportSource react */
// "Uji asisten" (docs/feedback/PLAN.md, "Phase 5d"): an admin chats with the product's assistant using the settings form
// as it stands. Nothing is stored but the tokens: posts, votes, comments, and hand-offs are only shown. Each answer
// lists the assistant's steps (searches and where each result came from, what it read, what it would write) and usage.
import { lazy, Suspense, useRef, useState, type FormEvent } from 'react'
import { FileText, Globe, Lightbulb, RotateCcw, Send, UserRound } from 'lucide-react'
import { STATUS_LABELS, type MessageCard, type Product, type TestEvent, type TraceStep } from '@/features/feedback/contract'
import { readEventStream } from '@/features/feedback/portal/visitor-api'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Textarea } from '@/ui/components/textarea'
import { formatNumber } from './usage'

const MarkdownPreview = lazy(() => import('../app/MarkdownPreview'))

type Usage = Extract<TestEvent, { t: 'usage' }>
type Answer = { text: string; status: string; cards: MessageCard[]; trace: TraceStep[]; usage: Usage | null; error: string | null; handoff: boolean; done: boolean }
type Turn = { question: string; answer: Answer }
export type PlaygroundDraft = { assistantName: string; model: string; instructions: string }

const EMPTY: Answer = { text: '', status: 'Menyiapkan…', cards: [], trace: [], usage: null, error: null, handoff: false, done: false }
const POST_VERBS = { created: 'Akan membuat masukan', voted: 'Akan mendukung masukan', commented: 'Akan mengomentari masukan' } as const

export function AiPlayground({ product, draft, ready }: { product: Product; draft: PlaygroundDraft; ready: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const running = turns.length > 0 && !turns.at(-1)!.answer.done
  const update = (change: (answer: Answer) => Answer) =>
    setTurns(current => current.map((turn, index) => index === current.length - 1 ? { ...turn, answer: change(turn.answer) } : turn))

  async function send(event?: FormEvent) {
    event?.preventDefault()
    const question = body.trim()
    if (!question || running || !ready) return
    const messages = [...turns.flatMap(turn => [{ role: 'visitor', body: turn.question },
      ...(turn.answer.text.trim() ? [{ role: 'ai', body: turn.answer.text, posts: turn.answer.cards.flatMap(card => card.type === 'post' ? [card] : []) }] : [])]),
    { role: 'visitor', body: question }]
    setError(null)
    setBody('')
    setTurns(current => [...current, { question, answer: EMPTY }])
    const controller = new AbortController()
    abort.current = controller
    try {
      const response = await fetch(`/api/admin/feedback/products/${product.id}/ai-test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ messages, draft }),
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({})) as { error?: string; errors?: Record<string, string> }
        throw new Error(data.errors ? `Periksa pengaturan di atas: ${Object.values(data.errors).join(' ')}` : data.error || 'Uji gagal. Coba lagi.')
      }
      await readEventStream<TestEvent>(response.body, item => update(answer => apply(answer, item)))
      update(answer => ({ ...answer, status: '', done: true }))
    } catch (failure) {
      if (controller.signal.aborted) return
      setTurns(current => current.at(-1)?.answer.text ? current : current.slice(0, -1))
      update(answer => ({ ...answer, status: '', done: true }))
      setError(failure instanceof Error && failure.message !== 'Failed to fetch' ? failure.message : 'Koneksi terputus. Coba lagi.')
      setBody(current => current || question)
    }
  }

  function restart() {
    abort.current?.abort()
    setTurns([])
    setError(null)
  }

  return <Card>
    <CardHeader>
      <CardTitle>Uji asisten</CardTitle>
      <CardDescription>Bertanya seperti pengguna, dengan pengaturan di atas (termasuk yang belum disimpan). Tidak ada yang tersimpan:
        masukan, dukungan, dan penerusan ke tim hanya ditampilkan. Token tetap terpakai dan tercatat sebagai uji di halaman pemakaian.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {!ready && <p role="status" className="text-sm text-muted-foreground">Penyedia AI belum lengkap. Atur di <a href="/admin/feedback/ai" className="underline">Asisten AI</a>.</p>}
      {turns.length > 0 && <ol className="space-y-5" aria-label="Percakapan uji" aria-live="polite">
        {turns.map((turn, index) => <li key={index} className="space-y-3">
          <div className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-3 py-2 text-sm text-primary-foreground">{turn.question}</p></div>
          <AnswerView answer={turn.answer} name={draft.assistantName || 'Asisten'} product={product} />
        </li>)}
      </ol>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <form onSubmit={send} className="flex items-end gap-2">
        <Textarea aria-label="Pesan uji" rows={2} value={body} maxLength={4000} disabled={!ready} placeholder="Contoh: Bagaimana cara menyambungkan printer?"
          onChange={event => setBody(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }} />
        <Button type="submit" size="icon" disabled={!ready || running || !body.trim()} aria-label="Kirim"><Send /></Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Enter untuk kirim, Shift+Enter untuk baris baru.</span>
        {turns.length > 0 && <Button type="button" variant="outline" size="sm" onClick={restart}><RotateCcw />Mulai ulang</Button>}
      </div>
    </CardContent>
  </Card>
}

function apply(answer: Answer, event: TestEvent): Answer {
  switch (event.t) {
    case 'status': return { ...answer, status: event.text }
    case 'delta': return { ...answer, text: answer.text + event.text, status: '' }
    case 'card': return { ...answer, cards: [...answer.cards, event.card] }
    case 'trace': return { ...answer, trace: [...answer.trace, event.step] }
    case 'handoff': return { ...answer, handoff: true }
    case 'error': return { ...answer, error: event.text }
    case 'usage': return { ...answer, usage: event }
    case 'done': return { ...answer, status: '', done: true }
    default: return answer
  }
}

function AnswerView({ answer, name, product }: { answer: Answer; name: string; product: Product }) {
  const sources = answer.cards.filter(card => card.type !== 'post')
  const posts = answer.cards.flatMap(card => card.type === 'post' ? [card] : [])
  const handoff = answer.trace.find(step => step.tool === 'handoff_to_human' && !step.error)
  return <div className="max-w-[85%] space-y-2">
    <p className="text-xs text-muted-foreground">{name} · AI</p>
    {answer.text && <div className="rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-sm">
      <Suspense fallback={<p className="whitespace-pre-wrap">{answer.text}</p>}><MarkdownPreview source={answer.text} /></Suspense>
    </div>}
    {answer.status && <p role="status" className="text-xs text-muted-foreground">{answer.status}</p>}
    {answer.error && <p role="alert" className="text-sm text-destructive">{answer.error}</p>}
    {sources.length > 0 && <ul className="space-y-1 text-sm">{sources.map(card => card.type === 'source'
      ? <li key={`s${card.article_id}`}><a href={`/p/${product.slug}/bantuan/artikel/${card.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
          <FileText className="size-4 text-primary" aria-hidden="true" />Sumber: {card.title}</a></li>
      : card.type === 'page' ? <li key={`w${card.page_id}`}><a href={card.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
          <Globe className="size-4 text-primary" aria-hidden="true" />Sumber: {card.title}</a></li> : null)}</ul>}
    {posts.map(card => <p key={`p${card.post_id}`} className="flex items-start gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-sm">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <span><Badge variant="outline" className="mr-1.5">Simulasi</Badge>{POST_VERBS[card.action]}: {card.title}{card.post_id ? ` (${STATUS_LABELS[card.status]})` : ''}</span>
    </p>)}
    {answer.handoff && <p className="flex items-start gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-sm">
      <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <span><Badge variant="outline" className="mr-1.5">Simulasi</Badge>Akan diteruskan ke tim{handoff ? `: ${String(handoff.args.reason ?? '')}` : ''}
        {typeof handoff?.args.rule_id === 'number' ? ` (aturan #${handoff.args.rule_id})` : ''}</span>
    </p>}
    {(answer.trace.length > 0 || answer.usage) && <details className="rounded-md border px-3 py-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        Langkah asisten ({answer.trace.length}){answer.usage && ` · ${formatNumber(answer.usage.input + answer.usage.output)} token · ${(answer.usage.ms / 1000).toLocaleString('id', { maximumFractionDigits: 1 })} detik`}
      </summary>
      <ol className="mt-2 list-decimal space-y-2 pl-5">{answer.trace.map((step, index) => <li key={index}><StepView step={step} /></li>)}</ol>
      {answer.usage && <p className="mt-2 text-xs text-muted-foreground">Model {answer.usage.model} · {answer.usage.rounds} putaran · input {formatNumber(answer.usage.input)}, output {formatNumber(answer.usage.output)} token</p>}
    </details>}
  </div>
}

/** A chunk's heading already starts with its title ("Judul › Bagian"); a title alone when they are the same. */
const place = (title: string, heading: string) => !heading || heading === title ? title : heading.startsWith(title) ? heading : `${title} › ${heading}`

const quoted = (values: unknown) => (Array.isArray(values) ? values : [values]).map(value => `“${String(value)}”`).join(', ')

function StepView({ step }: { step: TraceStep }) {
  const args = step.args
  const head = {
    search_help: `Mencari di pusat bantuan: ${quoted(args.queries)}`,
    read_article: `Membaca artikel #${String(args.id)}${step.title ? `: ${step.title}` : ''}`,
    read_page: `Membaca halaman situs #${String(args.id)}${step.title ? `: ${step.title}` : ''}`,
    search_feedback: `Mencari masukan: ${quoted(args.query)}`,
    create_feedback: `Akan membuat masukan di papan #${String(args.board_id)}: ${quoted(args.title)}`,
    vote_feedback: `Akan mendukung masukan #${String(args.post_id)}`,
    comment_feedback: `Akan mengomentari masukan #${String(args.post_id)}: ${quoted(args.body)}`,
    cite_sources: `Menyebut sumber: ${[...(Array.isArray(args.ids) ? args.ids.map(id => `artikel #${id}`) : []), ...(Array.isArray(args.page_ids) ? args.page_ids.map(id => `halaman #${id}`) : [])].join(', ') || '–'}`,
    handoff_to_human: `Meneruskan ke tim: ${quoted(args.reason)}${typeof args.rule_id === 'number' ? ` (aturan #${args.rule_id})` : ''}`,
  }[step.tool] ?? `${step.tool}`
  return <div className="space-y-1">
    <p className="[overflow-wrap:anywhere]">{head}</p>
    {step.error && <p className="text-xs text-destructive">Gagal: {step.error}</p>}
    {step.note && <p className="text-xs text-muted-foreground">{step.note}</p>}
    {step.hits && <>
      <p className="text-xs text-muted-foreground">Pencarian semantik {step.semantic ? 'ikut dipakai' : 'tidak dipakai (mati atau tidak tersedia)'}.</p>
      {step.hits.length ? <ul className="space-y-1 text-xs">{step.hits.map(hit => <li key={`${hit.kind}${hit.id}${hit.heading}`} className="flex flex-wrap items-center gap-1">
        <span>{hit.kind === 'article' ? 'Artikel' : 'Halaman'} #{hit.id}: {place(hit.title, hit.heading)}</span>
        {hit.via.map(via => <Badge key={via} variant="secondary" className="px-1.5 py-0 text-[11px]">{via === 'keyword' ? 'kata kunci' : 'semantik'}</Badge>)}
      </li>)}</ul> : <p className="text-xs text-muted-foreground">Tidak ada hasil.</p>}
    </>}
    {step.posts && (step.posts.length
      ? <ul className="space-y-0.5 text-xs">{step.posts.map(post => <li key={post.post_id}>#{post.post_id}: {post.title} · {STATUS_LABELS[post.status]} · {formatNumber(post.votes)} dukungan</li>)}</ul>
      : <p className="text-xs text-muted-foreground">Tidak ada masukan serupa.</p>)}
  </div>
}
