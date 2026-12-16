/** @jsxImportSource react */
// One conversation (SPEC "Chat Grup and Pesan pribadi"): messages newest at the bottom, older ones on scroll up, day
// separators, replies, files and voice notes, cheers, "Dibaca N", and a menu per message (Balas, Cheers, Salin,
// Jadikan tugas, Jadikan pengumuman, Ubah, Hapus). Used by a room's Chat Grup tab and by Pesan.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, CheckCheck, CircleCheckBig, Copy, Download, FileIcon, Megaphone, MessageSquare, Mic, MoreHorizontal, Paperclip, Pencil, Reply, Send, SmilePlus, Square, Trash2, Type, X } from 'lucide-react'
import { EmptyState } from '@/ui/page'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { cn } from '@/ui/utils'
import type { Me, TextSize } from '../../contract'
import { COMM_LIMITS, type Message, type MessagePage } from '../../contract-comm'
import { messagesKey, quietPost, useMessages } from '../comm'
import { dayKey, fileSize } from '../format'
import { usePrefs } from '../me'
import { PersonAvatar } from '../people'
import { act, fileUrl, useRoom } from '../tasks'
import { MakeTaskDialog } from './MakeTaskDialog'
import { useCheers } from '../reactions'
import { sendEntry, useSends, type PendingSend } from '../sends'
import { SendFeedback } from './SendFeedback'

const PostDialog = lazy(() => import('../posts/PostDialog'))

const QUICK_CHEERS = ['👍', '❤️', '😂', '🎉', '🙏', '🙌']
const TEXT_SIZES: Record<TextSize, string> = { small: 'text-[13px]', normal: 'text-sm', large: 'text-base' }
const TEXT_SIZE_LABELS: Record<TextSize, string> = { small: 'Kecil', normal: 'Normal', large: 'Besar' }

type Person = { id: number; fullName: string }

const timeOf = (at: number, timeZone: string) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone }).format(at)

function dayLabel(at: number, timeZone: string, now = Date.now()) {
  const key = dayKey(at, timeZone)
  if (key === dayKey(now, timeZone)) return 'Hari ini'
  if (key === dayKey(now - 86_400_000, timeZone)) return 'Kemarin'
  return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(at)
}

const URL_PATTERN = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g

/** Message text with links and the names of mentioned people highlighted (plain text, never HTML). */
function MessageText({ text, mentions, people }: { text: string; mentions: number[]; people: Map<number, string> }) {
  const names = mentions.map(id => people.get(id)).filter((name): name is string => !!name).sort((a, b) => b.length - a.length)
  const parts: ReactNode[] = []
  text.split(URL_PATTERN).forEach((piece, index) => {
    if (index % 2 === 1) { parts.push(<a key={index} href={piece} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline underline-offset-2">{piece}</a>); return }
    if (!names.length) { parts.push(piece); return }
    const pattern = new RegExp(`(${names.map(name => `@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).join('|')})`, 'g')
    piece.split(pattern).forEach((chunk, inner) => parts.push(inner % 2 === 1 ? <span key={`${index}-${inner}`} className="rounded bg-primary/15 px-0.5 font-medium">{chunk}</span> : chunk))
  })
  return <p className="break-words whitespace-pre-wrap">{parts}</p>
}

function FilePart({ message }: { message: Message }) {
  const file = message.file
  if (!file) return null
  if (message.kind === 'voice' || file.kind === 'audio') return <audio controls preload="none" src={fileUrl(file.id)} className="h-10 w-60 max-w-full" aria-label="Pesan suara" />
  if (file.kind === 'image') return <a href={fileUrl(file.id)} target="_blank" rel="noopener"><img src={fileUrl(file.id)} alt={file.name} loading="lazy" className="max-h-64 max-w-full rounded-md object-cover" /></a>
  return <a href={fileUrl(file.id, true)} className="flex items-center gap-2 rounded-md border bg-background/60 p-2 text-foreground hover:bg-accent">
    <FileIcon className="size-5 shrink-0 text-muted-foreground" />
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{file.name}</span><span className="text-xs text-muted-foreground">{fileSize(file.size)}</span></span>
    <Download className="size-4 text-muted-foreground" />
  </a>
}

function CheerRow({ message, disabled }: { message: Message; disabled: boolean }) {
  const { cheers, toggle } = useCheers('message', message.id, message.cheers)
  if (!cheers.length) return null
  return <div className="mt-1 flex flex-wrap gap-1">{cheers.map(cheer => <button key={cheer.content} type="button" disabled={disabled} title={cheer.names.join(', ')}
    aria-pressed={cheer.mine} aria-label={`${cheer.content} ${cheer.count}: ${cheer.names.join(', ')}`}
    onClick={() => toggle(cheer.content)}
    className={cn('flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-xs', cheer.mine && 'border-primary bg-primary/10')}>
    {cheer.content}<span className="text-muted-foreground">{cheer.count}</span>
  </button>)}</div>
}

type Actions = { reply: (message: Message) => void; edit: (message: Message) => void; remove: (message: Message) => void; task: (message: Message) => void; post: (message: Message) => void }

function MessageMenu({ message, readOnly, actions }: { message: Message; readOnly: boolean; actions: Actions }) {
  const { toggle: cheer } = useCheers('message', message.id, message.cheers)
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground opacity-100 group-hover:opacity-100 md:opacity-0 data-[state=open]:opacity-100" aria-label="Menu pesan"><MoreHorizontal /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align={message.mine ? 'end' : 'start'} className="w-52">
      {!readOnly && <DropdownMenuItem onSelect={() => actions.reply(message)}><Reply />Balas</DropdownMenuItem>}
      {!readOnly && <DropdownMenuSub>
        <DropdownMenuSubTrigger><SmilePlus />Apresiasi</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="flex gap-0.5 p-1">{QUICK_CHEERS.map(emoji => <DropdownMenuItem key={emoji} className="px-1.5 text-lg" onSelect={() => cheer(emoji)} aria-label={`Apresiasi ${emoji}`}>{emoji}</DropdownMenuItem>)}</DropdownMenuSubContent>
      </DropdownMenuSub>}
      {message.text && <DropdownMenuItem onSelect={() => { void navigator.clipboard?.writeText(message.text).then(() => toast.success('Pesan disalin.')) }}><Copy />Salin</DropdownMenuItem>}
      {!readOnly && <>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => actions.task(message)}><CircleCheckBig />Jadikan tugas</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.post(message)}><Megaphone />Jadikan pengumuman</DropdownMenuItem>
      </>}
      {message.mine && !readOnly && <>
        <DropdownMenuSeparator />
        {(message.kind === 'text' || message.kind === 'file') && <DropdownMenuItem onSelect={() => actions.edit(message)}><Pencil />{message.kind === 'file' ? 'Ubah keterangan' : 'Ubah'}</DropdownMenuItem>}
        <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(message)}><Trash2 />Hapus</DropdownMenuItem>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>
}

/** "Dibaca N" under my last message; tap for the names. */
function ReadBy({ message, reads }: { message: Message; reads: MessagePage['reads'] }) {
  const readers = reads.filter(read => read.lastRead >= message.id)
  if (!readers.length) return <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground"><Check className="size-3" />Terkirim</span>
  return <Popover>
    <PopoverTrigger className="flex items-center gap-0.5 text-[11px] text-primary"><CheckCheck className="size-3" />Dibaca {readers.length}</PopoverTrigger>
    <PopoverContent align="end" className="w-56 p-2">
      <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">Sudah dibaca</p>
      <ul className="max-h-48 space-y-1 overflow-y-auto">{readers.map(read => <li key={read.userId} className="flex items-center gap-2 px-1 text-sm">
        <PersonAvatar id={read.userId} name={read.fullName} className="size-5" />{read.fullName}
      </li>)}</ul>
    </PopoverContent>
  </Popover>
}

function MessageItem({ message, previous, timeZone, people, readOnly, actions, reads, lastMine }: {
  message: Message; previous: Message | undefined; timeZone: string; people: Map<number, string>; readOnly: boolean; actions: Actions; reads: MessagePage['reads']; lastMine: boolean
}) {
  if (message.kind === 'system') {
    return <div className="flex justify-center py-1">
      <p className="max-w-[90%] rounded-full bg-muted px-3 py-1 text-center text-xs text-muted-foreground">
        {message.text}{message.ref && <> · <Link className="font-medium text-primary hover:underline" to={message.ref.type === 'card' ? `/app/ruang/${message.ref.roomId}/tugas?kartu=${message.ref.id}` : `/app/ruang/${message.ref.roomId}/pengumuman/${message.ref.id}`}>Buka</Link></>}
      </p>
    </div>
  }
  const grouped = previous && previous.kind !== 'system' && previous.author?.id === message.author?.id && message.createdAt - previous.createdAt < 5 * 60_000
  const mine = message.mine
  return <div id={`pesan-${message.id}`} className={cn('group flex gap-2', mine && 'flex-row-reverse', grouped ? 'mt-0.5' : 'mt-3')}>
    {!mine && <div className="w-8 shrink-0">{!grouped && <PersonAvatar id={message.author?.id ?? 0} name={message.author?.fullName ?? 'Mantan anggota'} className="size-8" />}</div>}
    <div className={cn('flex min-w-0 max-w-[85%] flex-col sm:max-w-[70%]', mine && 'items-end')}>
      {!grouped && <p className={cn('mb-0.5 text-xs text-muted-foreground', mine && 'text-right')}>
        {!mine && <span className="font-medium text-foreground">{message.author?.fullName ?? 'Mantan anggota'} </span>}{timeOf(message.createdAt, timeZone)}
      </p>}
      <div className={cn('flex items-start gap-1', mine && 'flex-row-reverse')}>
        <div className={cn('min-w-0 rounded-2xl px-3 py-2', message.deleted ? 'border border-dashed bg-transparent text-muted-foreground italic' : mine ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
          {message.deleted ? <p>Pesan dihapus</p> : <>
            {message.replyTo && <button type="button" onClick={() => document.getElementById(`pesan-${message.replyTo!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className={cn('mb-1 block w-full rounded-md border-l-2 px-2 py-1 text-left text-xs', mine ? 'border-primary-foreground/60 bg-primary-foreground/10' : 'border-primary bg-background/60')}>
              <span className="block font-medium">{message.replyTo.authorName ?? 'Mantan anggota'}</span>
              <span className="line-clamp-2 opacity-80">{message.replyTo.deleted ? 'Pesan dihapus' : message.replyTo.text}</span>
            </button>}
            <FilePart message={message} />
            {message.text && message.kind !== 'voice' && <div className={cn(message.file && 'mt-1')}><MessageText text={message.text} mentions={message.mentions} people={people} /></div>}
            {message.editedAt && <p className="mt-0.5 text-[10px] opacity-70">diubah</p>}
          </>}
        </div>
        {!message.deleted && <MessageMenu message={message} readOnly={readOnly} actions={actions} />}
      </div>
      {!message.deleted && <CheerRow message={message} disabled={readOnly} />}
      {lastMine && <ReadBy message={message} reads={reads} />}
    </div>
  </div>
}

function PendingMessage({ send, people, disabled }: { send: PendingSend; people: Map<number, string>; disabled: boolean }) {
  const content = send.content
  if (content.kind === 'comment') return null
  return <div className="mt-3 flex flex-col items-end gap-1">
    <div className="max-w-[85%] rounded-2xl border border-dashed bg-primary/10 px-3 py-2 sm:max-w-[70%]">
      {content.replyTo && <div className="mb-1 border-l-2 border-primary px-2 text-xs"><p className="font-medium">{content.replyTo.authorName ?? 'Mantan anggota'}</p><p className="line-clamp-2 text-muted-foreground">{content.replyTo.deleted ? 'Pesan dihapus' : content.replyTo.text}</p></div>}
      {content.kind === 'upload' && <p className="flex items-center gap-2 text-sm"><FileIcon className="size-4" />{content.voice ? 'Pesan suara' : content.file.name}<span className="text-xs text-muted-foreground">{fileSize(content.file.size)}</span></p>}
      {content.text && <MessageText text={content.text} mentions={content.kind === 'message' ? content.mentions : []} people={people} />}
    </div>
    <SendFeedback send={send} disabled={disabled} />
  </div>
}

/** A button that records a voice note (MediaRecorder) and sends it when stopped. */
function VoiceButton({ onRecorded, disabled }: { onRecorded: (file: File) => void; disabled: boolean }) {
  const [recording, setRecording] = useState<{ recorder: MediaRecorder; started: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  const cancelled = useRef(false)
  const activeRecorder = useRef<MediaRecorder | null>(null)
  const starting = useRef(false)
  const unavailable = useRef(disabled)
  unavailable.current = disabled
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; cancelled.current = true; if (activeRecorder.current?.state === 'recording') activeRecorder.current.stop() }
  }, [])
  useEffect(() => {
    if (disabled && activeRecorder.current?.state === 'recording') { cancelled.current = true; activeRecorder.current.stop() }
  }, [disabled])
  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [recording])
  async function start() {
    if (starting.current || activeRecorder.current || disabled) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast.error('Peramban ini tidak bisa merekam suara.'); return }
    starting.current = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current || unavailable.current) { for (const track of stream.getTracks()) track.stop(); return }
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(candidate => MediaRecorder.isTypeSupported(candidate)) ?? ''
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      const chunks: Blob[] = []
      cancelled.current = false
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = () => {
        for (const track of stream.getTracks()) track.stop()
        activeRecorder.current = null
        if (mounted.current) setRecording(null)
        if (!mounted.current || cancelled.current || !chunks.length) return
        const mime = (recorder.mimeType || type || 'audio/webm').split(';')[0]!
        const extension = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
        onRecorded(new File(chunks, `pesan-suara.${extension}`, { type: mime }))
      }
      recorder.start()
      activeRecorder.current = recorder
      setNow(Date.now())
      setRecording({ recorder, started: Date.now() })
    } catch { if (mounted.current) toast.error('Izinkan mikrofon untuk merekam pesan suara.') }
    finally { starting.current = false }
  }
  if (recording) {
    const seconds = Math.max(0, Math.floor((now - recording.started) / 1000))
    return <div className="flex items-center gap-1 rounded-full bg-destructive/10 px-2 text-sm text-destructive" role="status">
      <span className="size-2 animate-pulse rounded-full bg-destructive" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      <Button variant="ghost" size="icon" className="size-8" aria-label="Batalkan rekaman" onClick={() => { cancelled.current = true; recording.recorder.stop() }}><X /></Button>
      <Button size="icon" className="size-8" aria-label="Kirim pesan suara" onClick={() => recording.recorder.stop()}><Square className="size-3.5" /></Button>
    </div>
  }
  return <Button variant="ghost" size="icon" disabled={disabled} aria-label="Rekam pesan suara" onClick={() => void start()}><Mic /></Button>
}

/** The text box: Enter sends, Shift+Enter breaks the line; "@" suggests people; files and voice notes beside it. */
function Composer({ conversationId, people, replyTo, editing, onDone, disabled }: {
  conversationId: number; people: Person[]; replyTo: Message | null; editing: Message | null; onDone: () => void; disabled: boolean
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attachment, setAttachment] = useState<{ file: File; voice: boolean } | null>(null)
  const [mentioned, setMentioned] = useState<Person[]>([])
  const draftVersion = useRef(0)
  const submittedVersion = useRef(-1)
  const editingNow = useRef(editing)
  editingNow.current = editing
  const editInFlight = useRef(false)
  const [query, setQuery] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) { draftVersion.current++; setText(editing.text); setMentioned([]); box.current?.focus() }
    else if (replyTo) box.current?.focus()
  }, [editing, replyTo])
  const suggestions = query === null ? [] : people.filter(person => person.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 6)

  function changed(value: string) {
    draftVersion.current++
    setText(value)
    setError(null)
    const caret = box.current?.selectionStart ?? value.length
    const match = /(?:^|\s)@([\p{L}\p{N} .'-]{0,30})$/u.exec(value.slice(0, caret))
    setQuery(match ? match[1]!.trimStart() : null)
  }
  function pick(person: Person) {
    draftVersion.current++
    const caret = box.current?.selectionStart ?? text.length
    const before = text.slice(0, caret).replace(/@[\p{L}\p{N} .'-]{0,30}$/u, `@${person.fullName} `)
    setText(before + text.slice(caret))
    setMentioned(list => list.some(item => item.id === person.id) ? list : [...list, person])
    setQuery(null)
    box.current?.focus()
  }
  function clearDraft() {
    setText(''); setMentioned([]); setQuery(null); setError(null); onDone()
  }
  const reply = replyTo ? { id: replyTo.id, authorName: replyTo.author?.fullName ?? null, text: replyTo.text, deleted: replyTo.deleted } : null
  async function submit() {
    const value = text.trim()
    const version = draftVersion.current
    if (!value || editInFlight.current || disabled || submittedVersion.current === version) return
    if (value.length > COMM_LIMITS.message) { setError(`Pesan paling banyak ${COMM_LIMITS.message} karakter.`); return }
    if (editing) {
      const editedId = editing.id
      editInFlight.current = true
      setBusy(true)
      const ok = await act(`/api/ruangtim/messages/${editedId}`, 'PATCH', { text: value })
      editInFlight.current = false
      setBusy(false)
      if (ok && draftVersion.current === version && editingNow.current?.id === editedId) clearDraft()
      return
    }
    try {
      sendEntry(messagesKey(conversationId), { kind: 'message', text: value, replyTo: reply, mentions: mentioned.filter(person => value.includes(`@${person.fullName}`)).map(person => person.id) })
      submittedVersion.current = version
      clearDraft()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengirim. Draf tetap di sini.') }
  }
  function sendFile(file: File, voice = false) {
    if (disabled || busy) return
    try {
      sendEntry(messagesKey(conversationId), { kind: 'upload', file, voice, replyTo: reply, text: voice ? '' : text.trim() })
      setAttachment(null)
      if (voice) { setError(null); onDone() } else { submittedVersion.current = draftVersion.current; clearDraft() }
    } catch (failure) {
      setAttachment({ file, voice })
      setError(failure instanceof Error ? failure.message : 'Gagal mengunggah. Berkas belum dikirim.')
    }
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (suggestions.length && (event.key === 'Enter' || event.key === 'Tab')) { event.preventDefault(); pick(suggestions[0]!); return }
    if (event.key === 'Escape' && (replyTo || editing)) { event.preventDefault(); if (editing) setText(''); onDone(); return }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit() }
  }
  if (disabled) return <p className="border-t px-4 py-3 text-center text-sm text-muted-foreground">Percakapan ini hanya bisa dibaca.</p>
  return <div className="relative border-t bg-background p-2">
    {(replyTo || editing) && <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-primary bg-muted/60 px-2 py-1 text-xs">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{editing ? 'Ubah pesan' : `Membalas ${replyTo!.author?.fullName ?? 'Mantan anggota'}`}</p>
        {replyTo && <p className="truncate text-muted-foreground">{replyTo.text || (replyTo.kind === 'voice' ? '🎙 Pesan suara' : '📎 Berkas')}</p>}
      </div>
      <Button variant="ghost" size="icon" className="size-6" aria-label="Batal" onClick={() => { if (editing) setText(''); onDone() }}><X /></Button>
    </div>}
    {suggestions.length > 0 && <ul role="listbox" aria-label="Sebut seseorang" className="absolute bottom-full left-2 mb-1 w-60 rounded-md border bg-popover p-1 shadow-md">
      {suggestions.map(person => <li key={person.id}><button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent" onMouseDown={event => { event.preventDefault(); pick(person) }}>
        <PersonAvatar id={person.id} name={person.fullName} className="size-5" />{person.fullName}
      </button></li>)}
    </ul>}
    {error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}
    {attachment && <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-xs">
      <FileIcon className="size-4 shrink-0" /><span className="min-w-0 flex-1 break-all">{attachment.voice ? 'Pesan suara' : attachment.file.name} · Belum diunggah</span>
      <Button size="sm" variant="outline" onClick={() => sendFile(attachment.file, attachment.voice)}>{attachment.voice ? 'Kirim rekaman' : 'Kirim berkas'}</Button>
      <Button size="sm" variant="ghost" onClick={() => { setAttachment(null); setError(null) }}>Buang</Button>
    </div>}
    <div className="flex items-end gap-1">
      {!editing && <>
        <input ref={fileInput} type="file" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void sendFile(file); event.target.value = '' }} />
        <Button variant="ghost" size="icon" disabled={busy} aria-label="Lampirkan berkas" onClick={() => fileInput.current?.click()}><Paperclip /></Button>
      </>}
      <Textarea ref={box} value={text} rows={1} onChange={event => changed(event.target.value)} onKeyDown={onKey} placeholder="Tulis pesan… (@ untuk menyebut)" aria-label="Pesan"
        className="max-h-40 min-h-9 flex-1 resize-none py-2" maxLength={COMM_LIMITS.message} />
      {!editing && !text.trim() && <VoiceButton disabled={busy || !!attachment} onRecorded={file => void sendFile(file, true)} />}
      {(editing || text.trim()) && <Button size="icon" disabled={busy || !text.trim()} aria-label={editing ? 'Simpan' : 'Kirim'} onClick={() => void submit()}><Send /></Button>}
    </div>
  </div>
}

function TextSizeMenu({ size }: { size: TextSize }) {
  const save = usePrefs()
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Ukuran teks"><Type /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuLabel>Ukuran teks</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={size} onValueChange={value => void save({ textSize: value as TextSize }).catch(() => {})}>
        {(Object.keys(TEXT_SIZE_LABELS) as TextSize[]).map(option => <DropdownMenuRadioItem key={option} value={option}>{TEXT_SIZE_LABELS[option]}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
}

/** A conversation with its header, messages, and composer, filling its container's height. */
export function ChatView(props: { conversationId: number; me: Me; title?: ReactNode; onBack?: () => void; aside?: ReactNode }) {
  return <Conversation key={`${props.me.id}:${props.conversationId}`} {...props} />
}

function Conversation({ conversationId, me, title, onBack, aside }: { conversationId: number; me: Me; title?: ReactNode; onBack?: () => void; aside?: ReactNode }) {
  const { data, error } = useMessages(conversationId)
  const { data: room } = useRoom(data?.conversation.roomId ?? 0)
  const [older, setOlder] = useState<Message[]>([])
  const [hasOlder, setHasOlder] = useState<boolean | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [removing, setRemoving] = useState<Message | null>(null)
  const [task, setTask] = useState<Message | null>(null)
  const [post, setPost] = useState<Message | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const keepFrom = useRef<number | null>(null)
  const historyRequest = useRef<AbortController | null>(null)
  const lastVisible = useRef<number | undefined>(undefined)
  useEffect(() => () => historyRequest.current?.abort(), [])

  const people = useMemo<Person[]>(() => {
    if (!data) return []
    if (data.conversation.kind === 'direct') return data.conversation.other ? [data.conversation.other, { id: me.id, fullName: me.fullName }] : []
    return room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? []
  }, [data, room, me])
  const names = useMemo(() => new Map(people.map(person => [person.id, person.fullName])), [people])
  const messages = useMemo(() => {
    const newest = data?.messages ?? []
    const first = newest[0]?.id ?? Infinity
    return [...older.filter(message => message.id < first), ...newest]
  }, [older, data])

  const pending = useSends(messagesKey(conversationId), messages)

  // Read up to the newest message while the page is visible.
  const newestId = data?.messages.at(-1)?.id ?? 0
  useEffect(() => {
    if (!data || !newestId) return
    const mark = () => {
      if (document.visibilityState === 'visible' && newestId > data.myLastRead) quietPost(`/api/ruangtim/conversations/${conversationId}/read`, { messageId: newestId })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [conversationId, newestId, data?.myLastRead]) // eslint-disable-line react-hooks/exhaustive-deps

  // Stay at the bottom for new messages; keep the place when older ones are added above.
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const last = messages.at(-1)
    const ownArrival = last?.mine && last.id !== lastVisible.current
    lastVisible.current = last?.id
    if (keepFrom.current !== null) { element.scrollTop += element.scrollHeight - keepFrom.current; keepFrom.current = null; return }
    if (atBottom.current || ownArrival) element.scrollTop = element.scrollHeight
  }, [messages, pending.length])

  async function loadOlder() {
    const first = messages[0]
    if (!first || historyRequest.current || hasOlder === false || !(hasOlder ?? data?.hasMore)) return
    const controller = new AbortController()
    historyRequest.current = controller
    setLoadingOlder(true)
    try {
      const response = await fetch(`${messagesKey(conversationId)}?before=${first.id}`, { signal: controller.signal })
      if (!response.ok) throw new Error()
      const page = await response.json() as MessagePage
      if (controller.signal.aborted) return
      keepFrom.current = scroller.current?.scrollHeight ?? null
      setOlder(list => [...page.messages, ...list])
      setHasOlder(page.hasMore)
    } catch { if (!controller.signal.aborted) toast.error('Gagal memuat pesan lama.') }
    finally { historyRequest.current = null; if (!controller.signal.aborted) setLoadingOlder(false) }
  }

  if (error && !data) return <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">{error.message}</div>
  if (!data) return <div className="h-full" role="status" aria-label="Memuat" />
  const readOnly = data.conversation.readOnly
  const timeZone = me.company.timeZone
  const lastMineId = [...messages].reverse().find(message => message.mine && !message.deleted && message.kind !== 'system')?.id
  const actions: Actions = {
    reply: message => { setEditing(null); setReplyTo(message) },
    edit: message => { setReplyTo(null); setEditing(message) },
    remove: setRemoving, task: setTask, post: setPost,
  }
  const more = hasOlder ?? data.hasMore
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex items-center gap-2 border-b px-3 py-2">
      {onBack && <Button variant="ghost" size="icon" className="md:hidden" aria-label="Kembali" onClick={onBack}><ArrowLeft /></Button>}
      <div className="min-w-0 flex-1">{title ?? <p className="truncate font-medium">{data.conversation.title}</p>}</div>
      {aside}
      <TextSizeMenu size={me.prefs.textSize} />
    </div>
    <div ref={scroller} className={cn('min-h-0 flex-1 overflow-y-auto px-3 py-2', TEXT_SIZES[me.prefs.textSize])} role="log" aria-live="polite" aria-label="Pesan"
      onScroll={event => {
        const element = event.currentTarget
        atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
        if (element.scrollTop < 120) void loadOlder()
      }}>
      {more && <div className="flex justify-center py-2"><Button variant="ghost" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? 'Memuat…' : 'Muat pesan sebelumnya'}</Button></div>}
      {!messages.length && !pending.length && <EmptyState className="my-6 border-none" icon={MessageSquare} title={data.conversation.kind === 'direct' ? 'Mulai obrolan' : 'Belum ada pesan'}
        description={data.conversation.kind === 'direct' ? 'Pesan ini hanya terlihat oleh kalian berdua.' : 'Tulis pesan pertama untuk tim di ruang ini.'} />}
      {messages.map((message, index) => {
        const previous = messages[index - 1]
        const newDay = !previous || dayKey(previous.createdAt, timeZone) !== dayKey(message.createdAt, timeZone)
        return <div key={message.id}>
          {newDay && <div className="my-3 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />{dayLabel(message.createdAt, timeZone)}<span className="h-px flex-1 bg-border" /></div>}
          <MessageItem message={message} previous={newDay ? undefined : previous} timeZone={timeZone} people={names} readOnly={readOnly} actions={actions} reads={data.reads} lastMine={message.id === lastMineId} />
        </div>
      })}
      {pending.map(send => <PendingMessage key={send.clientId} send={send} people={names} disabled={readOnly} />)}
    </div>
    <Composer conversationId={conversationId} people={people.filter(person => person.id !== me.id)} replyTo={replyTo} editing={editing} disabled={readOnly}
      onDone={() => { setReplyTo(null); setEditing(null); atBottom.current = true }} />
    <ConfirmDialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null) }} title="Hapus pesan?" destructive confirmLabel="Hapus pesan"
      description="Pesan ini akan tampil sebagai &quot;Pesan dihapus&quot; untuk semua orang. Berkasnya ikut terhapus."
      onConfirm={async () => { if (removing) await act(`/api/ruangtim/messages/${removing.id}`, 'DELETE'); setRemoving(null) }} />
    <MakeTaskDialog message={task} me={me} defaultRoomId={data.conversation.roomId} onClose={() => setTask(null)} />
    {post && <Suspense fallback={null}><PostDialog me={me} open onOpenChange={open => { if (!open) setPost(null) }} roomId={data.conversation.roomId ?? undefined}
      source={{ messageId: post.id, text: post.text, author: post.author?.fullName ?? 'Mantan anggota' }} /></Suspense>}
  </div>
}
