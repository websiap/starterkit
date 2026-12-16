/** @jsxImportSource react */
// Pesan (`/app/pesan`, `/app/pesan/:id`): my direct chats and the chats of my rooms on the left, the open one on the
// right; on phones the list or the chat fills the screen. "Pesan baru" picks a colleague. Direct messages are seen by
// their two people only.
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Hash, Mail, PenSquare, Search } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { EmptyState } from '@/ui/page'
import { cn } from '@/ui/utils'
import type { ConversationSummary } from '../../contract-comm'
import { useConversations } from '../comm'
import { relativeTime } from '../format'
import { useOnline } from '../live'
import { useMe } from '../me'
import { PersonAvatar } from '../people'
import { act, usePeople } from '../tasks'
import { ChatView } from './ChatView'

const linkOf = (chat: ConversationSummary) => chat.kind === 'room' ? `/app/ruang/${chat.roomId}/chat` : `/app/pesan/${chat.id}`

function NewChat({ open, onOpenChange, meId }: { open: boolean; onOpenChange: (open: boolean) => void; meId: number }) {
  const navigate = useNavigate()
  const { data: people = [] } = usePeople()
  const [query, setQuery] = useState('')
  const [starting, setStarting] = useState<number | null>(null)
  const pending = useRef(false)
  const shown = people.filter(person => person.id !== meId && person.fullName.toLowerCase().includes(query.trim().toLowerCase()))
  async function start(userId: number) {
    if (pending.current) return
    pending.current = true
    setStarting(userId)
    const opened = await act<{ id: number }>('/api/ruangtim/conversations', 'POST', { userId })
    pending.current = false
    setStarting(null)
    if (opened) { onOpenChange(false); navigate(`/app/pesan/${opened.id}`) }
  }
  return <Dialog open={open} onOpenChange={next => { if (!pending.current) onOpenChange(next) }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader><DialogTitle>Pesan baru</DialogTitle><DialogDescription>Hanya kalian berdua yang bisa membacanya.</DialogDescription></DialogHeader>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input disabled={starting !== null} value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari rekan kerja…" className="pl-8" autoFocus aria-label="Cari rekan kerja" />
      </div>
      <ul className="max-h-72 overflow-y-auto">{shown.map(person => <li key={person.id}>
        <button type="button" disabled={starting !== null} aria-busy={starting === person.id} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent disabled:opacity-60" onClick={() => void start(person.id)}>
          <PersonAvatar id={person.id} name={person.fullName} className="size-7" />{person.fullName}{starting === person.id && <span role="status" className="ml-auto text-xs text-muted-foreground">Membuka…</span>}
        </button>
      </li>)}</ul>
    </DialogContent>
  </Dialog>
}

function ChatList({ chats, active }: { chats: ConversationSummary[]; active: number | null }) {
  const online = useOnline()
  if (!chats.length) return null
  return <ul>{chats.map(chat => <li key={chat.id}>
    <Link to={linkOf(chat)} aria-current={chat.id === active ? 'page' : undefined}
      className="flex items-center gap-3 px-3 py-2.5 hover:bg-accent/60 aria-[current=page]:bg-accent">
      {chat.other
        ? <span className="relative"><PersonAvatar id={chat.other.id} name={chat.other.fullName} className="size-9" />
          {online.has(chat.other.id) && <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-background" aria-label="Online" />}</span>
        : <span className="flex size-9 items-center justify-center rounded-full bg-muted"><Hash className="size-4 text-muted-foreground" /></span>}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={cn('truncate text-sm', chat.unread > 0 && 'font-semibold')}>{chat.title}</span>
          {chat.last && <span className="shrink-0 text-[11px] text-muted-foreground">{relativeTime(chat.last.at)}</span>}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-xs text-muted-foreground">{chat.last ? `${chat.last.mine ? 'Kamu: ' : chat.kind === 'room' && chat.last.authorName ? `${chat.last.authorName.split(' ')[0]}: ` : ''}${chat.last.text}` : 'Belum ada pesan'}</span>
          {chat.unread > 0 && <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{chat.unread > 99 ? '99+' : chat.unread}</span>}
        </span>
      </span>
    </Link>
  </li>)}</ul>
}

export default function Messages() {
  const { data: me } = useMe()
  const navigate = useNavigate()
  const active = Number(useParams().conversationId) || null
  const { data: chats } = useConversations()
  const [starting, setStarting] = useState(false)
  if (!me) return null
  const direct = chats?.filter(chat => chat.kind === 'direct') ?? []
  const rooms = chats?.filter(chat => chat.kind === 'room') ?? []
  return <div className="flex h-[calc(100dvh-9.5rem)] min-h-[420px] overflow-hidden rounded-lg border bg-background md:h-[calc(100dvh-7.5rem)]">
    <div className={cn('flex w-full flex-col border-r md:w-80 md:shrink-0', active && 'hidden md:flex')}>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <h1 className="font-semibold">Pesan</h1>
        <Button size="sm" onClick={() => setStarting(true)}><PenSquare />Pesan baru</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chats && !chats.length && <p className="p-4 text-sm text-muted-foreground">Belum ada percakapan.</p>}
        {direct.length > 0 && <><p className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">Pesan pribadi</p><ChatList chats={direct} active={active} /></>}
        {rooms.length > 0 && <><p className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">Chat ruang</p><ChatList chats={rooms} active={active} /></>}
      </div>
    </div>
    <div className={cn('min-w-0 flex-1', !active && 'hidden md:block')}>
      {active
        ? <ChatView key={active} conversationId={active} me={me} onBack={() => navigate('/app/pesan')} />
        : <EmptyState className="m-6 h-[calc(100%-3rem)] border-none" icon={Mail} title="Pilih percakapan" description="Pesan pribadi hanya terlihat oleh kalian berdua, tidak juga oleh Administrator."
          />}
    </div>
    <NewChat open={starting} onOpenChange={setStarting} meId={me.id} />
  </div>
}
