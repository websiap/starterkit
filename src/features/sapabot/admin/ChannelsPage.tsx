/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Calendar, Check, Copy, MessageCircle, Plug, Send, Settings, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { ChannelsSummary } from '../contract'

function WebhookCopyRow({ label, path }: { label: string; path: string }) {
  const [copied, setCopied] = useState(false)
  const fullUrl = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path

  function copy() {
    navigator.clipboard?.writeText(fullUrl).then(() => {
      setCopied(true)
      toast.success('URL webhook disalin.')
      setTimeout(() => setCopied(false), 1800)
    })
  }

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded border bg-muted/50 px-2.5 py-1.5 text-xs">{fullUrl}</code>
        <Button variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  )
}

export default function ChannelsPage() {
  const { data } = useQuery({
    queryKey: ['sapabot', 'channels'],
    queryFn: () => request<ChannelsSummary>('/api/admin/sapabot/channels'),
  })
  const [testingTg, setTestingTg] = useState(false)

  async function testTelegram() {
    setTestingTg(true)
    try {
      const res = await request<{ ok: boolean; error?: string }>('/api/admin/sapabot/channels/test-telegram', 'POST', {})
      if (res.ok) toast.success('Pesan tes berhasil dikirim ke Telegram pemilik.')
      else toast.error(res.error ?? 'Gagal mengirim pesan tes.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pesan tes.')
    } finally {
      setTestingTg(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Koneksi Kanal"
        description="Status koneksi kanal pelanggan dan URL webhook untuk Telegram, WhatsApp Cloud API, GOWA, serta Cal.com."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/settings">
              <Settings className="mr-1.5 h-4 w-4" />
              Atur Kredensial
            </Link>
          </Button>
        }
      />

      {data && (
        <div className="rounded-lg border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Notifikasi Pemilik (Handoff & Alert):</span>
            {data.ownerAlertChannels.length > 0 ? (
              data.ownerAlertChannels.map(ch => (
                <Badge key={ch} variant="success">{ch}</Badge>
              ))
            ) : (
              <Badge variant="warning">Belum ada jalur notifikasi aktif</Badge>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-sky-600" />
              <h2 className="font-semibold">Telegram Bot</h2>
            </div>
            <Badge variant={data?.telegram.configured ? 'success' : 'secondary'}>
              {data?.telegram.configured ? 'Terhubung' : 'Belum diatur'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Ideal untuk uji coba cepat, dukungan pelanggan Telegram, dan notifikasi handoff/watchdog ke pemilik.
          </p>
          <WebhookCopyRow label="Webhook URL (setWebhook)" path="/api/webhooks/telegram" />
          {data?.telegram.ownerAlertReady && (
            <Button variant="outline" size="sm" onClick={testTelegram} disabled={testingTg}>
              {testingTg ? 'Mengirim…' : 'Kirim Tes ke Telegram Pemilik'}
            </Button>
          )}
        </div>

        <div className="space-y-3 rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              <h2 className="font-semibold">WhatsApp Cloud API (Meta)</h2>
            </div>
            <Badge variant={data?.whatsapp.configured ? 'success' : 'secondary'}>
              {data?.whatsapp.configured ? 'Terhubung' : 'Belum diatur'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            API resmi Meta tanpa perantara BSP. Verifikasi GET & tanda tangan HMAC-SHA256 otomatis aktif.
          </p>
          <WebhookCopyRow label="Callback URL (Meta App Dashboard)" path="/api/webhooks/whatsapp" />
        </div>

        <div className="space-y-3 rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-600" />
              <h2 className="font-semibold">GOWA (WhatsApp Web Multidevice)</h2>
            </div>
            <Badge variant={data?.gowa.configured ? 'success' : 'secondary'}>
              {data?.gowa.configured ? 'Terhubung' : 'Belum diatur'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Integrasi self-hosted go-whatsapp-web-multidevice: mendukung anti-replay HMAC, auto-pause saat pemilik membalas dari HP (<code>is_from_me</code>), dan alert saat koneksi terputus.
          </p>
          <WebhookCopyRow label="WHATSAPP_WEBHOOK URL" path="/api/webhooks/gowa" />
          {data?.gowa.baseUrl && (
            <p className="text-xs text-muted-foreground">
              Server: <code>{data.gowa.baseUrl}</code>
              {data.gowa.deviceId ? ` · Device: ${data.gowa.deviceId}` : ''}
            </p>
          )}
        </div>

        <div className="space-y-3 rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-violet-600" />
              <h2 className="font-semibold">Cal.com (Jadwal & Janji Temu)</h2>
            </div>
            <Badge variant={data?.calcom.configured ? 'success' : 'secondary'}>
              {data?.calcom.configured ? 'Aktif' : 'Opsional'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Memungkinkan tool <code>scheduleAppointment</code> mengecek slot kosong dan memesan jadwal langsung ke kalender Anda.
          </p>
          {data?.calcom.timeZone && (
            <p className="text-xs text-muted-foreground">Zona waktu: <code>{data.calcom.timeZone}</code></p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Plug className="h-3.5 w-3.5" />
        <span>Semua token dan webhook secret disimpan terenkripsi dengan SETTINGS_KEY di menu Pengaturan.</span>
      </div>
    </div>
  )
}
