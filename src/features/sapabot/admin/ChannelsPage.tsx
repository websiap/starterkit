/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bell, Calendar, Check, Copy, MessageCircle, Plug, Send, Settings, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import type { ChannelsSummary, TelegramBot, TelegramStatus } from '../contract'

type DrawerKind = null | 'telegram' | 'whatsapp' | 'gowa' | 'calcom' | 'alerts'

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
        <Button variant="outline" size="sm" onClick={copy} type="button">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  )
}

/** Nobody checks these connections but the owner. */
const TryItYourself = () => (
  <p className="text-xs text-muted-foreground">
    Aplikasi ini belum memeriksa sambungannya. Cobalah: kirim pesan ke nomor ini dari HP lain, lalu lihat apakah pesannya muncul di Kotak Masuk dan terjawab.
  </p>
)

const TELEGRAM_BADGE: Record<TelegramStatus['state'], { label: string; variant: 'success' | 'warning' | 'secondary' | 'destructive' }> = {
  none: { label: 'Belum dihubungkan', variant: 'secondary' },
  connected: { label: 'Terhubung', variant: 'success' },
  elsewhere: { label: 'Terhubung ke alamat lain', variant: 'warning' },
  unregistered: { label: 'Belum terhubung', variant: 'warning' },
  unsecured: { label: 'Perlu dihubungkan ulang', variant: 'warning' },
  refused: { label: 'Token ditolak', variant: 'destructive' },
  unreachable: { label: 'Tersimpan, belum diperiksa', variant: 'warning' },
}

const PROBLEM_BADGE = { label: 'Ada masalah', variant: 'warning' } as const

/** What the owner should know and do, when the bot does not simply work. */
function telegramNotice({ state, host, problem, missesPresses }: TelegramStatus): string | null {
  switch (state) {
    case 'elsewhere': return `Pesan untuk bot ini dikirim ke ${host ?? 'alamat lain'}, bukan ke sini. Tekan "Hubungkan ulang" kalau pesannya harus masuk ke sini.`
    case 'unregistered': return 'Pesan pelanggan belum masuk ke sini. Tekan "Hubungkan ulang".'
    case 'unsecured': return 'Sambungan lama ini tidak punya pengaman, jadi pesannya belum diterima. Biasanya pengaman terpasang sendiri begitu ada pesan masuk. Supaya pasti, tekan "Hubungkan ulang".'
    case 'refused': return 'Telegram tidak mengenal token ini lagi. Ambil token baru di @BotFather, lalu tekan "Ganti token".'
    case 'unreachable': return 'Telegram tidak bisa dihubungi, jadi sambungannya belum bisa diperiksa. Muat ulang halaman ini nanti.'
    case 'connected': return problem ?? (missesPresses ? 'Tombol menu belum sampai ke aplikasi ini. Tekan "Hubungkan ulang".' : null)
    default: return null
  }
}

export default function ChannelsPage() {
  const { data } = useQuery({
    queryKey: ['sapabot', 'channels'],
    queryFn: () => request<ChannelsSummary>('/api/admin/sapabot/channels'),
  })

  const { data: telegram, isPending: checkingTg } = useQuery({
    queryKey: ['sapabot', 'channels', 'telegram'],
    queryFn: () => request<TelegramStatus>('/api/admin/sapabot/channels/telegram'),
  })

  const telegramWorks = telegram?.state === 'connected' && !telegram.problem
  const telegramBadge = telegram && (telegram.problem ? PROBLEM_BADGE : TELEGRAM_BADGE[telegram.state])

  const [drawer, setDrawer] = useState<DrawerKind>(null)
  const [saving, setSaving] = useState(false)
  const [testingTg, setTestingTg] = useState(false)

  // Telegram fields
  const [tgToken, setTgToken] = useState('')
  const [reconnecting, setReconnecting] = useState(false)
  const [askDisconnect, setAskDisconnect] = useState(false)
  const [tgOwnerChatId, setTgOwnerChatId] = useState('')

  // WhatsApp Cloud fields
  const [waPhoneId, setWaPhoneId] = useState('')
  const [waAccessToken, setWaAccessToken] = useState('')
  const [waVerifyToken, setWaVerifyToken] = useState('')
  const [waAppSecret, setWaAppSecret] = useState('')

  // GOWA fields
  const [gowaBaseUrl, setGowaBaseUrl] = useState('')
  const [gowaUsername, setGowaUsername] = useState('')
  const [gowaPassword, setGowaPassword] = useState('')
  const [gowaDeviceId, setGowaDeviceId] = useState('')
  const [gowaWebhookSecret, setGowaWebhookSecret] = useState('')

  // Cal.com fields
  const [calApiKey, setCalApiKey] = useState('')
  const [calEventTypeId, setCalEventTypeId] = useState('')
  const [calEventTypes, setCalEventTypes] = useState('')
  const [calTimeZone, setCalTimeZone] = useState('Asia/Jakarta')

  // Owner alert email
  const [ownerEmail, setOwnerEmail] = useState('')

  function openDrawer(kind: Exclude<DrawerKind, null>) {
    if (kind === 'telegram') {
      setTgToken('')
    } else if (kind === 'whatsapp') {
      setWaPhoneId(data?.whatsapp.phoneNumberId ?? '')
      setWaAccessToken('')
      setWaVerifyToken('')
      setWaAppSecret('')
    } else if (kind === 'gowa') {
      setGowaBaseUrl(data?.gowa.baseUrl ?? '')
      setGowaUsername(data?.gowa.username ?? '')
      setGowaPassword('')
      setGowaDeviceId(data?.gowa.deviceId ?? '')
      setGowaWebhookSecret('')
    } else if (kind === 'calcom') {
      setCalApiKey('')
      setCalEventTypeId(data?.calcom.eventTypeId ?? '')
      setCalEventTypes(data?.calcom.eventTypesJson ?? '')
      setCalTimeZone(data?.calcom.timeZone || 'Asia/Jakarta')
    } else if (kind === 'alerts') {
      setTgOwnerChatId(data?.telegram.ownerTelegramChatId ?? '')
      setOwnerEmail(data?.ownerEmail ?? '')
    }
    setDrawer(kind)
  }

  async function connectTelegram(token?: string) {
    const { bot } = await request<{ bot: TelegramBot }>('/api/admin/sapabot/channels/telegram', 'POST', { token })
    toast.success(`Terhubung ke ${bot.name} (@${bot.username}).`)
  }

  async function reconnectTelegram() {
    setReconnecting(true)
    try {
      await connectTelegram()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghubungkan bot.')
    } finally {
      setReconnecting(false)
    }
  }

  async function disconnectTelegram() {
    await request('/api/admin/sapabot/channels/telegram', 'DELETE', {})
    toast.success('Bot Telegram diputus.')
  }

  async function saveDrawer() {
    if (!drawer) return
    setSaving(true)
    try {
      if (drawer === 'telegram') {
        await connectTelegram(tgToken.trim())
      } else if (drawer === 'whatsapp') {
        const changes: Record<string, unknown> = { 'sapabot.waPhoneNumberId': waPhoneId.trim() }
        if (waAccessToken.trim()) changes['sapabot.waAccessToken'] = waAccessToken.trim()
        if (waVerifyToken.trim()) changes['sapabot.waVerifyToken'] = waVerifyToken.trim()
        if (waAppSecret.trim()) changes['sapabot.waAppSecret'] = waAppSecret.trim()
        await request('/api/admin/settings/sapabot-channels', 'PUT', { changes })
        toast.success('Pengaturan WhatsApp Cloud API disimpan.')
      } else if (drawer === 'gowa') {
        const changes: Record<string, unknown> = {
          'sapabot.gowaBaseUrl': gowaBaseUrl.trim(),
          'sapabot.gowaUsername': gowaUsername.trim(),
          'sapabot.gowaDeviceId': gowaDeviceId.trim(),
        }
        if (gowaPassword.trim()) changes['sapabot.gowaPassword'] = gowaPassword.trim()
        if (gowaWebhookSecret.trim()) changes['sapabot.gowaWebhookSecret'] = gowaWebhookSecret.trim()
        await request('/api/admin/settings/sapabot-channels', 'PUT', { changes })
        toast.success('Pengaturan GOWA disimpan.')
      } else if (drawer === 'calcom') {
        const changes: Record<string, unknown> = {
          'sapabot.calcomEventTypeId': calEventTypeId.trim(),
          'sapabot.calcomEventTypes': calEventTypes.trim(),
          'sapabot.calcomTimeZone': calTimeZone.trim() || 'Asia/Jakarta',
        }
        if (calApiKey.trim()) changes['sapabot.calcomApiKey'] = calApiKey.trim()
        await request('/api/admin/settings/sapabot-calcom', 'PUT', { changes })
        toast.success('Pengaturan Cal.com disimpan.')
      } else if (drawer === 'alerts') {
        await request('/api/admin/settings/sapabot-channels', 'PUT', {
          changes: {
            'sapabot.ownerTelegramChatId': tgOwnerChatId.trim(),
            'sapabot.ownerEmail': ownerEmail.trim(),
          },
        })
        toast.success('Pengaturan notifikasi pemilik disimpan.')
      }
      setDrawer(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.')
    } finally {
      setSaving(false)
    }
  }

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
        description="Hubungkan Telegram, WhatsApp Cloud API, GOWA, dan Cal.com dari halaman ini."
      />

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Bell className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">Notifikasi Pemilik (Handoff & Alert):</span>
            {data.ownerAlertChannels.length > 0 ? (
              data.ownerAlertChannels.map(ch => (
                <Badge key={ch} variant="success">{ch}</Badge>
              ))
            ) : (
              <Badge variant="warning">Belum ada jalur notifikasi aktif</Badge>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={() => openDrawer('alerts')}>
            <Settings className="mr-1.5 h-3.5 w-3.5" />
            Atur Notifikasi
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Telegram */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-sky-600" />
                <h2 className="font-semibold">Telegram Bot</h2>
              </div>
              {telegramBadge && <Badge variant={telegramBadge.variant}>{telegramBadge.label}</Badge>}
              {checkingTg && <Badge variant="secondary">Memeriksa…</Badge>}
            </div>
            {telegram?.bot && (
              <p className="text-sm">
                <span className="font-medium">{telegram.bot.name}</span>{' '}
                <a className="text-primary underline-offset-4 hover:underline" href={`https://t.me/${telegram.bot.username}`} target="_blank" rel="noreferrer">
                  @{telegram.bot.username}
                </a>
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Pelanggan menulis ke bot Telegram Anda, dan pesannya masuk ke Kotak Masuk. Bot yang sama bisa mengirim pemberitahuan ke Anda.
            </p>
            {telegram && telegramNotice(telegram) && (
              <p className="rounded border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs">{telegramNotice(telegram)}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {telegram?.state === 'none' ? (
              <Button size="sm" onClick={() => openDrawer('telegram')}>
                <Plug className="mr-1.5 h-3.5 w-3.5" />
                Hubungkan Telegram
              </Button>
            ) : telegram && (
              <>
                {telegram.state !== 'refused' && (
                  <Button size="sm" variant={telegramWorks ? 'outline' : 'default'} onClick={reconnectTelegram} disabled={reconnecting}>
                    {reconnecting ? 'Menghubungkan…' : 'Hubungkan ulang'}
                  </Button>
                )}
                <Button size="sm" variant={telegram.state === 'refused' ? 'default' : 'outline'} onClick={() => openDrawer('telegram')}>Ganti token</Button>
                <Button size="sm" variant="outline" onClick={() => setAskDisconnect(true)}>Putuskan</Button>
              </>
            )}
            {data?.telegram.ownerAlertReady && (
              <Button variant="outline" size="sm" onClick={testTelegram} disabled={testingTg}>
                {testingTg ? 'Mengirim…' : 'Kirim tes ke pemilik'}
              </Button>
            )}
          </div>
        </div>

        {/* WhatsApp Cloud API */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-emerald-600" />
                <h2 className="font-semibold">WhatsApp Cloud API (Meta)</h2>
              </div>
              <Badge variant={data?.whatsapp.configured ? 'warning' : 'secondary'}>
                {data?.whatsapp.configured ? 'Tersimpan, belum diperiksa' : 'Belum diatur'}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              API resmi Meta tanpa perantara BSP. Verifikasi GET & tanda tangan HMAC-SHA256 otomatis aktif.
            </p>
            <WebhookCopyRow label="Callback URL (Meta App Dashboard)" path="/api/webhooks/whatsapp" />
            {data?.whatsapp.configured && <TryItYourself />}
          </div>
          <div>
            <Button size="sm" variant={data?.whatsapp.configured ? 'outline' : 'default'} onClick={() => openDrawer('whatsapp')}>
              <Settings className="mr-1.5 h-3.5 w-3.5" />
              Atur WA Cloud
            </Button>
          </div>
        </div>

        {/* GOWA */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-emerald-600" />
                <h2 className="font-semibold">GOWA (WhatsApp Web Multidevice)</h2>
              </div>
              <Badge variant={data?.gowa.configured ? 'warning' : 'secondary'}>
                {data?.gowa.configured ? 'Tersimpan, belum diperiksa' : 'Belum diatur'}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Integrasi self-hosted go-whatsapp-web-multidevice: mendukung anti-replay HMAC, auto-pause saat pemilik membalas dari HP (<code>is_from_me</code>), dan alert saat koneksi terputus.
            </p>
            <WebhookCopyRow label="WHATSAPP_WEBHOOK URL" path="/api/webhooks/gowa" />
            {data?.gowa.configured && <TryItYourself />}
            {data?.gowa.baseUrl && (
              <p className="text-xs text-muted-foreground">
                Server: <code>{data.gowa.baseUrl}</code>
                {data.gowa.deviceId ? ` · Device: ${data.gowa.deviceId}` : ''}
              </p>
            )}
          </div>
          <div>
            <Button size="sm" variant={data?.gowa.configured ? 'outline' : 'default'} onClick={() => openDrawer('gowa')}>
              <Settings className="mr-1.5 h-3.5 w-3.5" />
              Atur GOWA
            </Button>
          </div>
        </div>

        {/* Cal.com */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-5">
          <div className="space-y-3">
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
              Memungkinkan tool Jadwal Cal.com mengecek slot kosong dan memesan janji temu langsung ke kalender Anda.
            </p>
            {data?.calcom.timeZone && (
              <p className="text-xs text-muted-foreground">Zona waktu: <code>{data.calcom.timeZone}</code></p>
            )}
          </div>
          <div>
            <Button size="sm" variant="outline" onClick={() => openDrawer('calcom')}>
              <Settings className="mr-1.5 h-3.5 w-3.5" />
              Atur Cal.com
            </Button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Plug className="h-3.5 w-3.5" />
        <span>Semua token dan webhook secret disimpan terenkripsi dengan SETTINGS_KEY. Kolom secret yang dibiarkan kosong mempertahankan nilai tersimpan.</span>
      </div>

      {/* Inline FormSheet drawers */}
      <FormSheet
        open={drawer === 'telegram'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Hubungkan bot Telegram"
        description="Aplikasi memeriksa token, lalu menyambungkan bot ke sini. Anda tidak perlu mengatur alamat apa pun."
        dirty={Boolean(tgToken)}
        busy={saving}
        submitLabel={saving ? 'Menghubungkan…' : 'Hubungkan'}
        onSubmit={saveDrawer}
      >
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>Di Telegram, buka <a className="text-primary underline-offset-4 hover:underline" href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> dan kirim <code>/newbot</code>.</li>
            <li>Ikuti petunjuknya sampai Anda mendapat token.</li>
            <li>Salin token itu, tempel di sini, lalu tekan Hubungkan.</li>
          </ol>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="tg-token">Token bot</label>
            <input
              id="tg-token"
              type="password"
              autoComplete="off"
              required
              value={tgToken}
              onChange={e => setTgToken(e.target.value)}
              placeholder="123456789:ABC-DEF…"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              aria-describedby="tg-token-hint"
            />
            <p id="tg-token-hint" className="text-xs text-muted-foreground">
              Token ini seperti kata sandi: jangan dibagikan. Kalau bot ini sedang dipakai aplikasi lain, pesannya pindah ke sini.
            </p>
          </div>
        </div>
      </FormSheet>
      <ConfirmDialog
        open={askDisconnect}
        onOpenChange={setAskDisconnect}
        title="Putuskan bot Telegram?"
        description="Pesan pelanggan di Telegram tidak masuk lagi, dan pemberitahuan lewat Telegram berhenti. Percakapan lama tetap ada. Untuk menyambungkan lagi, Anda perlu token dari @BotFather."
        confirmLabel="Putuskan"
        destructive
        onConfirm={disconnectTelegram}
      />

      <FormSheet
        open={drawer === 'whatsapp'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Pengaturan WhatsApp Cloud API (Meta)"
        description="Ambil kredensial dari Meta App Dashboard → WhatsApp → API Setup."
        dirty={Boolean(waPhoneId !== (data?.whatsapp.phoneNumberId ?? '') || waAccessToken || waVerifyToken || waAppSecret)}
        busy={saving}
        onSubmit={saveDrawer}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wa-phone">Phone Number ID</label>
            <input
              id="wa-phone"
              type="text"
              value={waPhoneId}
              onChange={e => setWaPhoneId(e.target.value)}
              placeholder="Contoh: 109876543210987"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wa-token">
              Access Token {data?.whatsapp.hasAccessToken && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input
              id="wa-token"
              type="password"
              value={waAccessToken}
              onChange={e => setWaAccessToken(e.target.value)}
              placeholder={data?.whatsapp.hasAccessToken ? 'Kosongkan untuk pertahankan token lama' : 'EAAG…'}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wa-verify">
              Webhook Verify Token {data?.whatsapp.hasVerifyToken && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input
              id="wa-verify"
              type="password"
              value={waVerifyToken}
              onChange={e => setWaVerifyToken(e.target.value)}
              placeholder="Token bebas yang didaftarkan di Meta Webhook"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wa-secret">
              App Secret {data?.whatsapp.hasAppSecret && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input
              id="wa-secret"
              type="password"
              value={waAppSecret}
              onChange={e => setWaAppSecret(e.target.value)}
              placeholder="Untuk verifikasi X-Hub-Signature-256"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'gowa'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Pengaturan GOWA (WhatsApp Web Multidevice)"
        description="Atur WHATSAPP_WEBHOOK di server GOWA Anda ke URL webhook di kartu GOWA, dan samakan WHATSAPP_WEBHOOK_SECRET."
        dirty={Boolean(
          gowaBaseUrl !== (data?.gowa.baseUrl ?? '') ||
            gowaUsername !== (data?.gowa.username ?? '') ||
            gowaDeviceId !== (data?.gowa.deviceId ?? '') ||
            gowaPassword ||
            gowaWebhookSecret,
        )}
        busy={saving}
        onSubmit={saveDrawer}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="gowa-url">Base URL Server GOWA</label>
            <input
              id="gowa-url"
              type="url"
              value={gowaBaseUrl}
              onChange={e => setGowaBaseUrl(e.target.value)}
              placeholder="https://wa.domainanda.com"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="gowa-secret">
              Webhook Secret {data?.gowa.hasWebhookSecret && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input
              id="gowa-secret"
              type="password"
              value={gowaWebhookSecret}
              onChange={e => setGowaWebhookSecret(e.target.value)}
              placeholder="Sama dengan WHATSAPP_WEBHOOK_SECRET di GOWA"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="gowa-user">Basic Auth User (opsional)</label>
              <input
                id="gowa-user"
                type="text"
                value={gowaUsername}
                onChange={e => setGowaUsername(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="gowa-pass">
                Password {data?.gowa.hasPassword && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
              </label>
              <input
                id="gowa-pass"
                type="password"
                value={gowaPassword}
                onChange={e => setGowaPassword(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="gowa-dev">Device ID (opsional, multi-device)</label>
            <input
              id="gowa-dev"
              type="text"
              value={gowaDeviceId}
              onChange={e => setGowaDeviceId(e.target.value)}
              placeholder="Kosongkan jika single-device"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'calcom'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Pengaturan Agenda Cal.com"
        description="Hubungkan akun Cal.com agar bot dapat mengecek jadwal kosong dan membuat booking."
        dirty={Boolean(
          calApiKey ||
            calEventTypeId !== (data?.calcom.eventTypeId ?? '') ||
            calEventTypes !== (data?.calcom.eventTypesJson ?? '') ||
            calTimeZone !== (data?.calcom.timeZone || 'Asia/Jakarta'),
        )}
        busy={saving}
        onSubmit={saveDrawer}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="cal-key">
              Cal.com API Key {data?.calcom.hasApiKey && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input
              id="cal-key"
              type="password"
              value={calApiKey}
              onChange={e => setCalApiKey(e.target.value)}
              placeholder="cal_live_…"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="cal-et">Event Type ID Bawaan</label>
              <input
                id="cal-et"
                type="text"
                value={calEventTypeId}
                onChange={e => setCalEventTypeId(e.target.value)}
                placeholder="12345"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="cal-tz">Zona Waktu</label>
              <input
                id="cal-tz"
                type="text"
                value={calTimeZone}
                onChange={e => setCalTimeZone(e.target.value)}
                placeholder="Asia/Jakarta"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="cal-map">Peta Layanan → Event Type ID (JSON opsional)</label>
            <textarea
              id="cal-map"
              rows={3}
              value={calEventTypes}
              onChange={e => setCalEventTypes(e.target.value)}
              placeholder='{"konsultasi": 12345, "demo": 67890}'
              className="w-full rounded-md border bg-background px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'alerts'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Notifikasi Pemilik"
        description="Tujuan pemberitahuan saat pelanggan minta manusia (tiket eskalasi), watchdog error, atau GOWA terputus."
        dirty={tgOwnerChatId !== (data?.telegram.ownerTelegramChatId ?? '') || ownerEmail !== (data?.ownerEmail ?? '')}
        busy={saving}
        onSubmit={saveDrawer}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="alert-tg">Telegram Chat ID Pemilik</label>
            <input
              id="alert-tg"
              type="text"
              value={tgOwnerChatId}
              onChange={e => setTgOwnerChatId(e.target.value)}
              placeholder="Contoh: 123456789 (memerlukan Telegram Bot Token)"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="alert-email">Email Pemilik (via SMTP starterkit)</label>
            <input
              id="alert-email"
              type="email"
              value={ownerEmail}
              onChange={e => setOwnerEmail(e.target.value)}
              placeholder="pemilik@tokoanda.com"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              aria-describedby="alert-email-hint"
            />
            <p id="alert-email-hint" className="text-xs text-muted-foreground">
              Email baru terkirim setelah server SMTP diaktifkan di Pengaturan, bagian Email (SMTP).
            </p>
          </div>
        </div>
      </FormSheet>
    </div>
  )
}
