/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bot, Inbox, Pause, Play, Send, Sparkles, User } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request, RequestError, type Workspace } from '@/ui/shared'
import { customerNumber, type ConversationRow, type InboxConversationItem, type ThreadMessage } from '../contract'
import { normalizeText } from '../auto/contract'
import { SendProblem } from './SendProblem'
import { useLiveInbox } from './useLiveInbox'

const CHANNEL_LABEL: Record<string, string> = {
  telegram: 'Telegram',
  whatsapp: 'WA Cloud',
  gowa: 'GOWA',
}

function formatTime(ms: number) {
  return new Date(ms).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** A photo is fetched only when staff ask for it: each time costs a request to Telegram. */
function CustomerPhoto({ conversationId, messageId }: { conversationId: string; messageId: string }) {
  const [state, setState] = useState<'closed' | 'open' | 'failed'>('closed')
  if (state === 'closed') {
    return <Button type="button" size="sm" variant="outline" className="mt-1 h-7 px-2.5 text-xs" onClick={() => setState('open')}>Lihat foto</Button>
  }
  if (state === 'failed') return <p className="mt-1 text-xs text-muted-foreground">Foto ini tidak bisa dibuka lagi.</p>
  return (
    <img
      src={`/api/sapabot/inbox/${encodeURIComponent(conversationId)}/photo?message=${encodeURIComponent(messageId)}`}
      alt="Foto dari pelanggan"
      className="mt-1 max-h-80 max-w-[82%] rounded-lg border"
      onError={() => setState('failed')}
    />
  )
}

export default function InboxPage() {
  useLiveInbox()
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('c') ?? ''
  const [filter, setFilter] = useState<'all' | 'escalated' | 'paused'>('all')
  const [search, setSearch] = useState('')
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [resumeNote, setResumeNote] = useState('')
  const [showResumeNote, setShowResumeNote] = useState(false)

  const listQuery = useQuery({
    queryKey: ['sapabot', 'inbox', filter, search],
    queryFn: () => {
      const qs = new URLSearchParams()
      if (filter !== 'all') qs.set('f', filter)
      if (search.trim()) qs.set('q', search.trim())
      return request<{ items: InboxConversationItem[] }>(`/api/sapabot/inbox?${qs.toString()}`)
    },
  })

  const threadQuery = useQuery({
    queryKey: ['sapabot', 'thread', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () =>
      request<{ conversation: ConversationRow & { is_paused: boolean }; messages: ThreadMessage[] }>(
        `/api/sapabot/inbox/${encodeURIComponent(selectedId)}`,
      ),
  })

  async function sendHumanReply(e: React.FormEvent) {
    e.preventDefault()
    const text = replyText.trim()
    if (!text || !selectedId || sending) return
    setSending(true)
    try {
      await request(`/api/sapabot/inbox/${encodeURIComponent(selectedId)}/reply`, 'POST', { text })
      setReplyText('')
      toast.success('Balasan terkirim (bot dijeda 1 jam untuk percakapan ini).')
    } catch (err) {
      const detail = err instanceof RequestError ? (err.data as { detail?: string }).detail : undefined
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim balasan.', { description: detail && `Teks asli: ${detail}`, duration: detail ? 15_000 : undefined })
    } finally {
      setSending(false)
    }
  }

  async function pauseConversation() {
    if (!selectedId) return
    try {
      await request(`/api/sapabot/inbox/${encodeURIComponent(selectedId)}/pause`, 'POST', {})
      toast.success('Bot dijeda 1 jam untuk percakapan ini.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menjeda bot.')
    }
  }

  async function resumeConversation(withNote = false) {
    if (!selectedId) return
    try {
      await request(`/api/sapabot/inbox/${encodeURIComponent(selectedId)}/resume`, 'POST', {
        summary: withNote ? resumeNote.trim() : '',
      })
      setResumeNote('')
      setShowResumeNote(false)
      toast.success('Percakapan dikembalikan ke SapaBot.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengembalikan ke bot.')
    }
  }

  async function suggestReply() {
    if (!selectedId || suggesting) return
    setSuggesting(true)
    try {
      const res = await request<{ suggestion: string }>(
        `/api/sapabot/inbox/${encodeURIComponent(selectedId)}/suggest`,
        'POST',
        {},
      )
      if (res.suggestion) {
        setReplyText(res.suggestion)
        toast.success('Saran balasan AI siap di kotak ketik.')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat saran balasan.')
    } finally {
      setSuggesting(false)
    }
  }

  const items = listQuery.data?.items ?? []
  const activeConv = threadQuery.data?.conversation
  const messages = threadQuery.data?.messages ?? []

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kotak Masuk"
        description="Pantau percakapan pelanggan secara realtime, ambil alih kapan saja, atau gunakan saran balasan AI."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left pane: conversation list */}
        <div className="flex flex-col rounded-lg border bg-card">
          <div className="space-y-2 border-b p-3">
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama atau ID pelanggan…"
              className="w-full rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Semua'],
                  ['escalated', 'Perlu manusia'],
                  ['paused', 'Dijeda'],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  size="sm"
                  variant={filter === key ? 'default' : 'outline'}
                  onClick={() => setFilter(key)}
                  className="h-7 px-2.5 text-xs"
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="max-h-[560px] divide-y overflow-y-auto">
            {items.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Belum ada percakapan.</p>
            ) : (
              items.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setParams({ c: item.id })}
                  className={`flex w-full flex-col gap-1 p-3 text-left transition hover:bg-muted/50 ${
                    selectedId === item.id ? 'bg-muted' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">
                      {item.display_name || customerNumber(item.channel_user_id)}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {formatTime(item.last_message_at)}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    {item.last_message || '(belum ada pesan)'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant="secondary" className="text-[10px]">
                      {CHANNEL_LABEL[item.channel] ?? item.channel}
                    </Badge>
                    {item.has_open_ticket && (
                      <Badge variant="warning" className="text-[10px]">Tiket terbuka</Badge>
                    )}
                    {item.is_paused && (
                      <Badge variant="outline" className="text-[10px]">Dijeda</Badge>
                    )}
                    {item.last_send_state && (
                      <Badge variant={item.last_send_state === 'uncertain' ? 'outline' : 'destructive'} className="text-[10px]">
                        {item.last_send_state === 'uncertain' ? 'Belum pasti terkirim' : 'Gagal terkirim'}
                      </Badge>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right pane: thread */}
        <div className="flex min-h-[520px] flex-col rounded-lg border bg-card">
          {!selectedId || !activeConv ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState
                icon={Inbox}
                title={items.length === 0 ? 'Kotak masuk masih kosong' : 'Pilih percakapan'}
                description={
                  items.length === 0
                    ? 'Hubungkan Telegram, WhatsApp Cloud API, atau GOWA agar chat pelanggan masuk ke sini secara realtime.'
                    : 'Pilih salah satu percakapan di sebelah kiri untuk membaca riwayat chat dan membalas pelanggan.'
                }
                action={
                  items.length === 0 ? (
                    <div className="flex flex-wrap justify-center gap-2">
                      {isOwner && (
                        <Button asChild size="sm">
                          <a href="/admin/sapabot/channels">Hubungkan Kanal</a>
                        </Button>
                      )}
                      <Button asChild size="sm" variant="outline">
                        <Link to="/app/agent/uji">Coba di Uji Bot</Link>
                      </Button>
                    </div>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold">
                    {activeConv.display_name || customerNumber(activeConv.channel_user_id)}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {CHANNEL_LABEL[activeConv.channel] ?? activeConv.channel} · {customerNumber(activeConv.channel_user_id)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeConv.is_paused ? (
                    <>
                      <Button size="sm" variant="default" onClick={() => resumeConversation(false)}>
                        <Play className="mr-1.5 h-3.5 w-3.5" />
                        Kembalikan ke Bot
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setShowResumeNote(v => !v)}
                      >
                        + Catatan konteks
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={pauseConversation}>
                      <Pause className="mr-1.5 h-3.5 w-3.5" />
                      Ambil alih (Jeda 1 jam)
                    </Button>
                  )}
                </div>
              </div>

              {showResumeNote && (
                <div className="flex gap-2 border-b bg-muted/40 p-3">
                  <input
                    type="text"
                    value={resumeNote}
                    onChange={e => setResumeNote(e.target.value)}
                    placeholder="Contoh: Sudah disepakati pengiriman besok pagi…"
                    className="flex-1 rounded-md border bg-background px-3 py-1.5 text-sm outline-none"
                  />
                  <Button size="sm" onClick={() => resumeConversation(true)}>Simpan & Aktifkan Bot</Button>
                </div>
              )}

              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.map(m => {
                  const isUser = m.role === 'user'
                  const isOwner = m.role === 'owner'
                  let tools: { toolName: string }[] = []
                  if (m.tool_calls_json) {
                    try {
                      tools = JSON.parse(m.tool_calls_json)
                    } catch {
                      tools = []
                    }
                  }
                  // A typed "2" says little without its label; a pressed button is stored as the label already.
                  const chosen = isUser && /^(?:option|back|home):/.test(m.auto_ref ?? '') && m.auto_name && normalizeText(m.auto_name) !== normalizeText(m.content)
                    ? m.auto_name : null
                  return (
                    <div key={m.id} className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}>
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {isUser ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                        <span>{isUser ? 'Pelanggan' : isOwner ? 'Tim (Manusia)' : 'SapaBot'}</span>
                        <span>· {formatTime(m.created_at)}</span>
                      </div>
                      <div className="flex max-w-[82%] items-center gap-2">
                        <div
                          className={`min-w-0 break-words whitespace-pre-wrap rounded-lg px-3.5 py-2 text-sm ${
                            isUser
                              ? 'bg-muted text-foreground'
                              : isOwner
                                ? 'bg-emerald-600 text-white'
                                : 'bg-primary text-primary-foreground'
                          }`}
                        >
                          {m.content}
                        </div>
                        {chosen && <span className="shrink-0 text-xs text-muted-foreground">{chosen}</span>}
                      </div>
                      {m.has_photo && <CustomerPhoto conversationId={selectedId} messageId={m.id} />}
                      {!isUser && m.auto_ref && (
                        <Badge variant="secondary" className="mt-1 max-w-[82%] text-[10px]">
                          <span className="truncate">Balasan otomatis{m.auto_name && `: ${m.auto_name}`}</span>
                        </Badge>
                      )}
                      {m.send_problem && (
                        <div className="mt-1 max-w-[82%]">
                          <SendProblem problem={m.send_problem} uncertain={m.send_uncertain} error={m.send_error} />
                        </div>
                      )}
                      {tools.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {tools.map((t, idx) => (
                            <Badge key={idx} variant="secondary" className="text-[10px]">
                              tool: {t.toolName}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <form onSubmit={sendHumanReply} className="space-y-2 border-t p-3">
                <div className="flex flex-wrap justify-end gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    placeholder="Balas langsung sebagai manusia (otomatis jeda bot 1 jam)…"
                    disabled={sending}
                    className="min-w-0 flex-1 basis-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring sm:basis-0"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={suggestReply}
                    disabled={suggesting}
                    title="Sarankan balasan dengan AI Co-pilot"
                  >
                    <Sparkles className="mr-1.5 h-4 w-4" />
                    {suggesting ? 'Menyusun…' : 'Sarankan'}
                  </Button>
                  <Button type="submit" disabled={sending || !replyText.trim()}>
                    <Send className="mr-1.5 h-4 w-4" />
                    Kirim
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
