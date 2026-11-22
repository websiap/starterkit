/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Circle, Copy, ExternalLink, Search, Send } from 'lucide-react'
import { toast } from 'sonner'
import type { TelegramChats, TelegramStatus } from '@/features/mailbox-telegram/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const STATUS = '/api/admin/mailbox-telegram'

function Line({ ok, children }: { ok: boolean; children: ReactNode }) {
  return <li className="flex items-center gap-2">
    {ok ? <Check className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}<span>{children}</span>
  </li>
}

const copy = (value: string) => navigator.clipboard.writeText(value).then(() => toast.success('Disalin.'), () => toast.error('Tidak bisa menyalin.'))

/** `/admin/telegram`: the forwarding's state, how to set it up, a chat id finder, and a test message. */
export default function TelegramPage() {
  const { data: status, error } = useQuery<TelegramStatus>({ queryKey: [STATUS] })
  const [found, setFound] = useState<TelegramChats | null>(null)
  const [busy, setBusy] = useState<'chats' | 'test' | null>(null)

  const run = async (kind: 'chats' | 'test') => {
    setBusy(kind)
    try {
      if (kind === 'chats') setFound(await request<TelegramChats>(`${STATUS}/chats`))
      else { await request(`${STATUS}/test`, 'POST', {}); toast.success('Pesan uji terkirim. Periksa chat Telegram.') }
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Permintaan gagal.')
    } finally {
      setBusy(null)
    }
  }

  const ready = !!status && status.enabled && status.tokenUsable && !!status.chatId
  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Telegram" back={{ to: '/admin/settings', label: 'Pengaturan' }}
      description="Setiap surat yang masuk dikirim juga ke satu chat Telegram: pengirim, subjek, dan isi teksnya. Lampiran dan HTML tetap di aplikasi." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <Card>
      <CardHeader><CardTitle>Status</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {!status ? <Skeleton className="h-16 w-full" /> : <ul className="space-y-2 text-sm">
          <Line ok={status.tokenUsable}>{status.tokenUsable ? 'Token bot tersimpan.'
            : status.settingsKeyMissing ? 'SETTINGS_KEY belum diatur di Worker, jadi token tidak bisa disimpan atau dibaca.'
              : status.tokenSaved ? 'Token tersimpan tetapi tidak bisa dibuka (SETTINGS_KEY berganti). Isi ulang di Pengaturan.' : 'Token bot belum diisi.'}</Line>
          <Line ok={!!status.chatId}>{status.chatId ? <>Chat id: <code>{status.chatId}</code></> : 'Chat id belum diisi.'}</Line>
          <Line ok={status.enabled}>{status.enabled ? 'Penerusan menyala.' : 'Penerusan mati.'}</Line>
        </ul>}
        {ready && <Alert role="status"><AlertDescription>Surat baru dikirim ke Telegram. Gagal kirim tidak menolak suratnya: surat tetap tersimpan di aplikasi.</AlertDescription></Alert>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild><Link to="/admin/settings">Buka Pengaturan</Link></Button>
          <Button size="sm" variant="outline" disabled={!status?.tokenUsable || !status.chatId || busy !== null} onClick={() => run('test')}>
            <Send />{busy === 'test' ? 'Mengirim…' : 'Kirim pesan uji'}
          </Button>
        </div>
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Langkah</CardTitle><CardDescription>Semua di aplikasi Telegram, lalu di Pengaturan, bagian <strong>Telegram</strong>.</CardDescription></CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-3 pl-5 text-sm text-muted-foreground [&_strong]:text-foreground">
          <li>Buka <a className="underline" href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather<ExternalLink className="ml-0.5 inline size-3.5" /></a>, kirim <code>/newbot</code>, ikuti langkahnya, lalu salin <strong>token</strong> yang diberikan ke <strong>Token bot</strong> di Pengaturan dan Simpan.</li>
          <li>Kirim pesan apa saja ke bot itu dari akun Telegram yang akan menerima surat. Untuk grup: tambahkan bot ke grup, lalu kirim pesan di grup. Untuk kanal: jadikan bot admin kanal.</li>
          <li>Tekan <strong>Cari chat</strong> di bawah, salin chat id yang muncul ke <strong>Chat id</strong> di Pengaturan, nyalakan <strong>Teruskan ke Telegram</strong>, lalu Simpan.</li>
          <li>Tekan <strong>Kirim pesan uji</strong> di atas.</li>
        </ol>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle>Cari chat</CardTitle>
        <CardDescription>Chat yang menulis ke bot dalam sehari terakhir. Tidak berfungsi jika bot memakai webhook untuk aplikasi lain.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button size="sm" variant="outline" disabled={!status?.tokenUsable || busy !== null} onClick={() => run('chats')}>
          <Search />{busy === 'chats' ? 'Mencari…' : 'Cari chat'}
        </Button>
        {found && <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Bot: {found.bot ? <strong className="text-foreground">@{found.bot}</strong> : 'tanpa nama'}</p>
          {found.chats.length === 0 ? <p className="text-muted-foreground">Belum ada chat. Kirim pesan ke bot, lalu cari lagi.</p>
            : <ul className="divide-y rounded-md border">
              {found.chats.map(chat => <li key={chat.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">{chat.title} <span className="text-muted-foreground">({chat.type})</span></span>
                <code className="text-xs">{chat.id}</code>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Salin ${chat.id}`} onClick={() => copy(chat.id)}><Copy /></Button>
              </li>)}
            </ul>}
        </div>}
      </CardContent>
    </Card>
  </div>
}
