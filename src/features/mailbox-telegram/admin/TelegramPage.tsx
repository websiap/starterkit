/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, ExternalLink, Loader2, Search, Send, Unplug, Users } from 'lucide-react'
import { toast } from 'sonner'
import type { TelegramChat, TelegramChats, TelegramStatus } from '@/features/mailbox-telegram/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'

const API = '/api/admin/mailbox-telegram'
const POLL_MS = 3000
const WAIT_MS = 10 * 60 * 1000

type Pending = { bot: string; code: string; links: { private: string; group: string }; until: number }

const failed = (failure: unknown) => toast.error(failure instanceof Error ? failure.message : 'Permintaan gagal.')
const copy = (value: string) => navigator.clipboard.writeText(value).then(() => toast.success('Disalin.'), () => toast.error('Tidak bisa menyalin.'))

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return <section className="flex gap-4">
    <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium', done && 'border-success bg-success/15 text-success')} aria-label={done ? 'Selesai' : `Langkah ${n}`}>
      {done ? <Check className="size-4" /> : n}
    </span>
    <div className="min-w-0 flex-1 space-y-3 pb-2 text-sm">
      <h3 className="font-medium">{title}</h3>
      {children}
    </div>
  </section>
}

/** `/admin/telegram`: save a bot's token, then connect a chat with one tap on a `t.me` link; the page notices by itself. */
export default function TelegramPage() {
  const { data: status, error, refetch } = useQuery<TelegramStatus>({ queryKey: [API] })
  const [bot, setBot] = useState<string | null>(null)
  const [editingToken, setEditingToken] = useState(false)

  const hasToken = !!status?.tokenUsable
  const connected = hasToken && !!status?.chatId
  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Telegram"
      description="Email yang dipilih di Aturan dikirim juga ke satu chat Telegram, pribadi atau grup. Formatnya (lengkap, ringkas, atau notifikasi) juga dipilih per aturan. Lampiran dan tampilan HTML tetap di aplikasi." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {status?.settingsKeyMissing && <Alert variant="destructive"><AlertDescription>SETTINGS_KEY belum diatur di Worker, jadi token tidak bisa disimpan. Jalankan ulang deploy, atau atur secret itu di Cloudflare.</AlertDescription></Alert>}

    {!status ? <Skeleton className="h-64 w-full" /> : <Card>
      <CardContent className="space-y-6 pt-6">
        <Step n={1} title="Buat bot Telegram" done={hasToken && !editingToken}>
          {hasToken && !editingToken ? <div className="flex flex-wrap items-center gap-3">
            <span className="text-muted-foreground">Token bot tersimpan{bot ? <> untuk <strong className="text-foreground">@{bot}</strong></> : ''}.</span>
            <Button size="sm" variant="ghost" onClick={() => setEditingToken(true)}>Ganti bot</Button>
          </div> : <TokenForm saved={status.tokenSaved} onSaved={name => { setBot(name); setEditingToken(false); void refetch() }} onCancel={hasToken ? () => setEditingToken(false) : undefined} />}
        </Step>

        <Step n={2} title="Hubungkan chat" done={connected}>
          {!hasToken ? <p className="text-muted-foreground">Simpan token bot dulu.</p>
            : connected ? <Connected status={status} onChange={() => void refetch()} />
              : <Connect onBot={setBot} onConnected={() => void refetch()} />}
        </Step>

        <Step n={3} title="Pilih email yang dikirim" done={status.rules > 0}>
          {status.rules > 0
            ? <p className="text-muted-foreground">{status.rules} aturan aktif mengirim ke Telegram. Ubah di <a className="underline" href="/admin/rules">Aturan</a>.</p>
            : <div className="space-y-3">
              <p className="text-muted-foreground">Belum ada aturan yang mengirim ke Telegram, jadi belum ada email yang dikirim. Buat aturan dengan <strong className="text-foreground">Kirim juga ke Telegram</strong>, misalnya kondisi <strong className="text-foreground">Semua email</strong> untuk mengirim semuanya.</p>
              <Button size="sm" variant="outline" asChild><a href="/admin/rules">Buka Aturan</a></Button>
            </div>}
        </Step>
      </CardContent>
    </Card>}

    {hasToken && <ManualFinder onSaved={() => void refetch()} />}
  </div>
}

function TokenForm({ saved, onSaved, onCancel }: { saved: boolean; onSaved: (bot: string | null) => void; onCancel?: () => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const { bot } = await request<{ bot: string | null }>(`${API}/token`, 'POST', { token })
      toast.success(bot ? `Bot @${bot} tersimpan.` : 'Token tersimpan.')
      setToken('')
      onSaved(bot)
    } catch (failure) { failed(failure) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="space-y-3">
    <ol className="list-decimal space-y-1 pl-5 text-muted-foreground [&_strong]:text-foreground">
      <li>Buka <a className="font-medium text-foreground underline" href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather<ExternalLink className="ml-0.5 inline size-3.5" /></a> dan tekan <strong>Start</strong>.</li>
      <li>Kirim <code>/newbot</code>, lalu beri nama bot dan username yang berakhiran <code>bot</code>.</li>
      <li>BotFather membalas dengan <strong>token</strong>. Salin dan tempel di sini.</li>
    </ol>
    {saved && <p className="text-muted-foreground">Token yang tersimpan tidak bisa dibuka lagi. Tempel token baru.</p>}
    <div className="space-y-2">
      <Label htmlFor="telegram-token">Token bot</Label>
      <div className="flex gap-2">
        <Input id="telegram-token" value={token} onChange={event => setToken(event.target.value)} placeholder="123456789:AAH..." autoComplete="off" spellCheck={false} className="font-mono" />
        <Button type="submit" disabled={busy || !token.trim()}>{busy ? <Loader2 className="animate-spin" /> : null}Simpan</Button>
        {onCancel && <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Batal</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Diperiksa ke Telegram dulu, lalu disimpan terenkripsi. Pakai bot khusus untuk aplikasi ini.</p>
    </div>
  </form>
}

function Connect({ onBot, onConnected }: { onBot: (bot: string) => void; onConnected: () => void }) {
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const connected = useRef(onConnected)
  connected.current = onConnected

  async function start() {
    setBusy(true)
    try {
      const next = await request<Omit<Pending, 'until'>>(`${API}/connect`, 'POST', {})
      onBot(next.bot)
      setPending({ ...next, until: Date.now() + WAIT_MS })
    } catch (failure) { failed(failure) } finally { setBusy(false) }
  }

  // While links are shown, ask every few seconds whether someone pressed Start; stop on an answer, an error, or after a while.
  useEffect(() => {
    if (!pending) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      if (stopped) return
      if (Date.now() > pending.until) { setPending(null); toast.error('Waktu habis. Tekan Hubungkan lagi.'); return }
      try {
        const { chat } = await request<{ chat: TelegramChat | null }>(`${API}/connect/check`, 'POST', { code: pending.code })
        if (stopped) return
        if (chat) { toast.success(`Terhubung ke ${chat.title}.`); setPending(null); connected.current(); return }
      } catch (failure) { if (!stopped) { failed(failure); setPending(null) } return }
      timer = setTimeout(check, POLL_MS)
    }
    timer = setTimeout(check, POLL_MS)
    return () => { stopped = true; clearTimeout(timer) }
  }, [pending])

  if (!pending) return <div className="space-y-3">
    <p className="text-muted-foreground">Pilih ke mana email dikirim. Tidak perlu mencari chat id.</p>
    <Button onClick={start} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Hubungkan</Button>
  </div>

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <a href={pending.links.private} target="_blank" rel="noreferrer" className="rounded-lg border p-4 transition-colors hover:bg-muted/50">
        <div className="flex items-center gap-2 font-medium"><Send className="size-4" />Ke akun Telegram saya</div>
        <p className="mt-1 text-muted-foreground">Telegram terbuka di chat @{pending.bot}. Tekan <strong className="text-foreground">Start</strong>.</p>
      </a>
      <a href={pending.links.group} target="_blank" rel="noreferrer" className="rounded-lg border p-4 transition-colors hover:bg-muted/50">
        <div className="flex items-center gap-2 font-medium"><Users className="size-4" />Ke sebuah grup</div>
        <p className="mt-1 text-muted-foreground">Pilih grup, tambahkan bot, lalu tekan <strong className="text-foreground">Start</strong> jika diminta.</p>
      </a>
    </div>
    <div className="flex flex-wrap items-center gap-3 text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" />Menunggu Start dari Telegram…
      <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Batal</Button>
    </div>
    <p className="text-xs text-muted-foreground">Telegram ada di ponsel? Buka halaman ini di ponsel, atau salin link: <button type="button" className="underline" onClick={() => copy(pending.links.private)}>link chat pribadi</button> · <button type="button" className="underline" onClick={() => copy(pending.links.group)}>link grup</button>. Link berlaku sekali, sampai halaman ini ditutup.</p>
  </div>
}

function Connected({ status, onChange }: { status: TelegramStatus; onChange: () => void }) {
  const [busy, setBusy] = useState<'test' | 'enabled' | 'disconnect' | null>(null)
  async function run(kind: NonNullable<typeof busy>, action: () => Promise<unknown>, done?: string) {
    setBusy(kind)
    try { await action(); if (done) toast.success(done); onChange() } catch (failure) { failed(failure) } finally { setBusy(null) }
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Chat</span><code>{status.chatId}</code>
      <Badge variant={status.enabled ? 'success' : 'secondary'}>{status.enabled ? 'Meneruskan' : 'Dijeda'}</Badge>
    </div>
    <div className="flex items-center gap-3">
      <Switch id="telegram-enabled" checked={status.enabled} disabled={busy !== null}
        onCheckedChange={enabled => run('enabled', () => request(API, 'PATCH', { enabled }))} />
      <Label htmlFor="telegram-enabled">Kirim ke Telegram (matikan untuk jeda semua aturan Telegram)</Label>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run('test', () => request(`${API}/test`, 'POST', {}), 'Pesan uji terkirim. Periksa Telegram.')}>
        {busy === 'test' ? <Loader2 className="animate-spin" /> : <Send />}Kirim pesan uji
      </Button>
      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('disconnect', () => request(`${API}/disconnect`, 'POST', {}), 'Chat diputus. Hubungkan chat lain bila perlu.')}>
        <Unplug />Putuskan / ganti chat
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">Gagal kirim ke Telegram tidak menolak email: email tetap tersimpan di aplikasi.</p>
  </div>
}

/** The old way, kept for when a link does not reach the bot (some Telegram apps drop the start code): pick from recent chats, or type an id. */
function ManualFinder({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<TelegramChats | null>(null)
  const [chatId, setChatId] = useState('')
  const [busy, setBusy] = useState<'search' | 'save' | null>(null)
  async function search() {
    setBusy('search')
    try { setFound(await request<TelegramChats>(`${API}/chats`)) } catch (failure) { failed(failure) } finally { setBusy(null) }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy('save')
    try {
      await request(API, 'PATCH', { chatId, enabled: true })
      toast.success('Chat tersimpan dan penerusan menyala. Kirim pesan uji untuk memastikan.')
      setChatId('')
      onSaved()
    } catch (failure) { failed(failure) } finally { setBusy(null) }
  }
  return <Card>
    <CardHeader>
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div><CardTitle>Cara manual</CardTitle><CardDescription>Jika tombol Hubungkan tidak berhasil: cari chat id, atau ketik sendiri.</CardDescription></div>
        <ChevronDown className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
    </CardHeader>
    {open && <CardContent className="space-y-4 text-sm">
      <p className="text-muted-foreground">Kirim pesan apa saja ke bot (atau di grup yang berisi bot), lalu tekan Cari chat. Chat yang menulis ke bot dalam sehari terakhir muncul di sini; pilih salah satu.</p>
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={search}>{busy === 'search' ? <Loader2 className="animate-spin" /> : <Search />}Cari chat</Button>
      {found && (found.chats.length === 0 ? <p className="text-muted-foreground">Belum ada chat. Kirim pesan ke bot, lalu cari lagi.</p>
        : <ul className="divide-y rounded-md border">
          {found.chats.map(chat => <li key={chat.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 truncate">{chat.title} <span className="text-muted-foreground">({chat.type})</span></span>
            <code className="text-xs">{chat.id}</code>
            <Button type="button" variant="outline" size="xs" onClick={() => setChatId(chat.id)}>Pilih</Button>
          </li>)}
        </ul>)}
      <form onSubmit={save} className="space-y-2">
        <Label htmlFor="telegram-chat">Chat id</Label>
        <div className="flex gap-2">
          <Input id="telegram-chat" value={chatId} onChange={event => setChatId(event.target.value)} placeholder="-1001234567890 atau @namakanal" autoComplete="off" className="font-mono" />
          <Button type="submit" disabled={busy !== null || !chatId.trim()}>{busy === 'save' ? <Loader2 className="animate-spin" /> : null}Simpan</Button>
        </div>
      </form>
    </CardContent>}
  </Card>
}
