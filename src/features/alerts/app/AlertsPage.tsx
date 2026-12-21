/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Send, Settings } from 'lucide-react'
import { toast } from 'sonner'
import { KIND_LABELS, type AlertsOverview, type EmailStatus, type TelegramStatus, type TestResult } from '@/features/alerts/contract'
import { formatDateTime } from '@/features/sites/app/format'
import { SettingsDialog } from '@/features/sites/app/SettingsDialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

// SPEC section 9: where alerts go, which kinds are on, and what was sent. Settings are edited in a dialog here (`SettingsDialog`) and in Pengaturan > Peringatan.

type Variant = 'success' | 'destructive' | 'secondary' | 'warning'
const DELIVERY: Record<TelegramStatus | EmailStatus, { label: string; variant: Variant }> = {
  pending: { label: 'Menunggu', variant: 'warning' },
  queued: { label: 'Menunggu', variant: 'warning' },
  sending: { label: 'Mengirim', variant: 'warning' },
  sent: { label: 'Terkirim', variant: 'success' },
  failed: { label: 'Gagal', variant: 'destructive' },
  off: { label: 'Tidak diatur', variant: 'secondary' },
}

export default function AlertsPage() {
  const queryClient = useQueryClient()
  const { data, error } = useQuery<AlertsOverview>({ queryKey: ['/api/alerts'], refetchInterval: 30_000 })
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState(false)
  const ready = !!data && (data.telegram || data.email.ready)

  async function sendTest() {
    setSending(true)
    try {
      const result = await request<TestResult>('/api/alerts/test', 'POST')
      toast.success(result.telegram === 'sent' ? 'Pesan tes terkirim. Periksa Telegram.' : 'Email tes masuk antrean pengiriman.')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Gagal mengirim pesan tes.')
    } finally {
      setSending(false)
      void queryClient.invalidateQueries({ queryKey: ['/api/alerts'] })
    }
  }

  const off = data ? (Object.keys(data.kinds) as (keyof AlertsOverview['kinds'])[]).filter(kind => !data.kinds[kind]) : []
  return <div className="space-y-6">
    <PageHeader title="Peringatan" description="Kabar saat situs turun, naik lagi, koneksinya terputus, ada kerentanan baru, atau jadwal pembaruan selesai. Satu kabar per kejadian."
      actions={<>
        <Button variant="outline" onClick={() => setEditing(true)}><Settings />Atur peringatan</Button>
        <Button onClick={() => void sendTest()} disabled={sending || !ready}><Send />{sending ? 'Mengirim…' : 'Kirim pesan tes'}</Button>
      </>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {editing && <SettingsDialog section="alerts" title="Pengaturan peringatan" refresh={['/api/alerts']} onClose={() => setEditing(false)}
      description="Kabar dikirim lewat Telegram dan email. Pilih jenis kabar yang dikirim; token bot disimpan terenkripsi dan tidak ditampilkan kembali."
      onDone={message => { setEditing(false); toast.success(message) }} />}
    {data && !ready && <Alert role="status"><AlertDescription>
      Peringatan belum punya tujuan. Isi token bot dan chat id Telegram (buat bot lewat @BotFather dan masukkan ke chat tujuan), atau alamat email.
      <Button size="sm" className="mt-2" onClick={() => setEditing(true)}>Atur peringatan</Button>
    </AlertDescription></Alert>}
    {data && <div className="grid gap-4 sm:grid-cols-2">
      <Card className="min-w-0">
        <CardHeader><CardTitle>Telegram</CardTitle></CardHeader>
        <CardContent className="text-sm">{data.telegram ? <Badge variant="success">Siap</Badge> : <span className="text-muted-foreground">Token bot atau chat id belum diisi.</span>}</CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader><CardTitle>Email</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm">
          {!data.email.address ? <span className="text-muted-foreground">Alamat belum diisi.</span>
            : <p className="flex flex-wrap items-center gap-2"><span className="break-all">{data.email.address}</span>
              {data.email.ready ? <Badge variant="success">Siap</Badge> : <Badge variant="warning">SMTP belum aktif</Badge>}</p>}
        </CardContent>
      </Card>
    </div>}
    {!!off.length && <p className="text-sm text-muted-foreground">Dimatikan: {off.map(kind => KIND_LABELS[kind]).join(', ')}.</p>}
    <Card className="min-w-0">
      <CardHeader><CardTitle>Riwayat</CardTitle></CardHeader>
      <CardContent>
        {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
        {data?.log.length === 0 && <p className="text-sm text-muted-foreground">Belum ada peringatan.</p>}
        {!!data?.log.length && <div className="divide-y text-sm">{data.log.map(entry =>
          <div key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
            <span className="w-32 shrink-0 text-xs text-muted-foreground">{formatDateTime(entry.created_at)}</span>
            <span className="w-full min-w-0 break-words sm:w-auto sm:flex-1">
              <b>{KIND_LABELS[entry.kind]}</b>
              {entry.site_id !== null ? <> · <Link className="hover:text-primary hover:underline" to={`/app/sites/${entry.site_id}#monitoring`}>{entry.site_name}</Link></>
                : entry.site_name && <> · {entry.site_name}</>}
              {/* A schedule's first line is "🗓️ Jadwal <name>: <outcome>": the name is shown already, the outcome is what the kind does not say. */}
              {entry.kind === 'schedule' && <> · {entry.text.split('\n')[0].split(': ').pop()}</>}
              {entry.kind !== 'test' && <span className="block text-xs whitespace-pre-line text-muted-foreground">{entry.text.split('\n').slice(1).join('\n')}</span>}
              {entry.telegram_error && <span className="block text-xs text-destructive">Telegram: {entry.telegram_error}</span>}
              {entry.email_error && <span className="block text-xs text-destructive">Email: {entry.email_error}</span>}
            </span>
            <span className="flex flex-wrap gap-1">
              <Badge variant={DELIVERY[entry.telegram].variant}>Telegram: {DELIVERY[entry.telegram].label}</Badge>
              <Badge variant={DELIVERY[entry.email].variant}>Email: {DELIVERY[entry.email].label}</Badge>
            </span>
          </div>)}</div>}
      </CardContent>
    </Card>
  </div>
}
