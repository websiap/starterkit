/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Megaphone, Send } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request, type Workspace } from '@/ui/shared'
import type { CampaignResult, CampaignSummary, SegmentId, SegmentSummary } from '../campaigns'
import { customerNumber } from '../contract'
import { SendProblem } from './SendProblem'

interface CampaignsPayload {
  segments: SegmentSummary[]
  sentLast24h: number
  dailyCap: number
  recent: CampaignSummary[]
}

export default function CampaignsPage() {
  /** Only the Pemilik sends to many customers at once; the Tim CS reads what was sent. */
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data } = useQuery({
    queryKey: ['sapabot', 'campaigns'],
    queryFn: () => request<CampaignsPayload>('/api/sapabot/campaigns'),
  })

  const [editingCap, setEditingCap] = useState(false)
  const [capInput, setCapInput] = useState('250')
  const [savingCap, setSavingCap] = useState(false)

  async function saveCap(e: React.FormEvent) {
    e.preventDefault()
    const n = Number(capInput)
    if (!Number.isInteger(n) || n < 10 || n > 10000) {
      toast.error('Batas harian harus antara 10 hingga 10.000 pesan.')
      return
    }
    setSavingCap(true)
    try {
      await request('/api/admin/settings/sapabot', 'PUT', { changes: { 'sapabot.dailyCampaignCap': n } })
      toast.success(`Batas siaran harian diubah ke ${n} pesan / 24 jam.`)
      setEditingCap(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah batas harian.')
    } finally {
      setSavingCap(false)
    }
  }

  const segments = data?.segments ?? []
  const recent = data?.recent ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kampanye & Siaran"
        description={isOwner
          ? 'Kirim pesan terarah ke segmen pelanggan dengan pengunci anti-duplikat dan batas aman harian.'
          : 'Siaran yang sudah dikirim ke pelanggan. Hanya Pemilik yang bisa mengirim kampanye dan mengubah batas hariannya.'}
      />

      {data && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-card p-4 text-sm">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Megaphone className="h-4 w-4 text-primary" />
              <span className="font-medium">Batas pengaman siaran (24 jam terakhir):</span>
              <Badge variant={data.sentLast24h >= data.dailyCap ? 'warning' : 'success'}>
                {data.sentLast24h} / {data.dailyCap} pesan
              </Badge>
            </div>
            {isOwner && <>
              <p className="text-xs text-muted-foreground">
                Default 250 pesan/24 jam mengikuti batas awal Tier 1 WhatsApp Business agar nomor aman dari blokir/spam.
                Bisa disesuaikan jika akun WA Anda sudah terverifikasi atau dominan memakai Telegram.
              </p>
              <p className="text-xs text-muted-foreground">
                Meta bisa menagih setiap pesan lewat WhatsApp Cloud API, juga balasan kepada pelanggan. Tarifnya ada di Meta.
              </p>
            </>}
          </div>
          {isOwner && (editingCap ? (
            <form onSubmit={saveCap} className="flex items-center gap-1.5">
              <input
                type="number"
                min={10}
                max={10000}
                value={capInput}
                onChange={e => setCapInput(e.target.value)}
                className="w-24 rounded-md border bg-background px-2 py-1 text-xs"
              />
              <Button type="submit" size="sm" disabled={savingCap}>Simpan</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingCap(false)}>Batal</Button>
            </form>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setCapInput(String(data.dailyCap)); setEditingCap(true) }}
            >
              Ubah batas
            </Button>
          ))}
        </div>
      )}

      <div className={isOwner ? 'grid gap-6 lg:grid-cols-[1.2fr_1fr]' : undefined}>
        {isOwner && <NewCampaign segments={segments} />}

        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Riwayat Kampanye</h2>
          <p className="mt-1 mb-3 text-xs text-muted-foreground">
            WhatsApp Cloud API bisa baru melaporkan pesan yang tidak sampai beberapa saat setelah dikirim. Buka lagi halaman ini untuk melihat hasil terbaru.
          </p>
          {recent.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="Belum ada kampanye"
              description="Riwayat pengiriman kampanye akan tampil di sini."
            />
          ) : (
            <div className="divide-y">
              {recent.map(r => (
                <div key={r.campaign_key} className="space-y-2 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium break-words">{r.campaign_key}</p>
                      <p className="text-xs text-muted-foreground">{new Date(r.last_sent_at).toLocaleString('id-ID')}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="secondary">{r.sent} terkirim</Badge>
                      {r.failed > 0 && <Badge variant="destructive">{r.failed} gagal</Badge>}
                      {r.uncertain > 0 && <Badge variant="warning">{r.uncertain} belum pasti</Badge>}
                    </div>
                  </div>
                  {r.problems.length > 0 && <CampaignProblems campaign={r} isOwner={isOwner} />}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CampaignProblems({ campaign: { failed, uncertain, problems }, isOwner }: { campaign: CampaignSummary; isOwner: boolean }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs text-muted-foreground">Lihat siapa dan alasannya</summary>
      <div className="mt-2 space-y-3">
        {isOwner && failed > 0 && (
          <p className="text-xs">Untuk mencoba lagi yang gagal, kirim dengan kode kampanye dan segmen yang sama. Yang sudah menerima tidak dikirimi lagi.</p>
        )}
        {uncertain > 0 && (
          <p className="text-xs">Yang belum pasti mungkin sudah menerima, jadi tidak dikirimi lagi dengan kode ini. Pastikan lewat Kotak Masuk.</p>
        )}
        <ul className="max-h-96 space-y-3 overflow-y-auto">
          {problems.map(p => (
            <li key={p.conversation_id}>
              <Link to={`/app/inbox?c=${encodeURIComponent(p.conversation_id)}`} className="font-medium underline-offset-4 hover:underline">
                {p.display_name || customerNumber(p.channel_user_id)}
              </Link>
              <SendProblem problem={p.problem} uncertain={p.uncertain} error={p.error} />
            </li>
          ))}
        </ul>
        {failed + uncertain > problems.length && <p className="text-xs text-muted-foreground">Dan {failed + uncertain - problems.length} pelanggan lain.</p>}
      </div>
    </details>
  )
}

function NewCampaign({ segments }: { segments: SegmentSummary[] }) {
  const [segmentId, setSegmentId] = useState<SegmentId>('in_window_24h')
  const [campaignKey, setCampaignKey] = useState('')
  const [messageText, setMessageText] = useState('')
  const [sending, setSending] = useState(false)
  const [lastResult, setLastResult] = useState<CampaignResult | null>(null)

  async function submitCampaign(e: React.FormEvent) {
    e.preventDefault()
    if (!campaignKey.trim() || !messageText.trim() || sending) return
    setSending(true)
    setLastResult(null)
    try {
      const res = await request<CampaignResult>('/api/sapabot/campaigns/send', 'POST', {
        segmentId,
        campaignKey: campaignKey.trim(),
        messageText: messageText.trim(),
      })
      setLastResult(res)
      if (res.failed + res.uncertain > 0) toast.warning(`Kampanye selesai: ${res.sent} terkirim, ${res.failed} gagal, ${res.uncertain} belum pasti. Lihat Riwayat Kampanye.`)
      else toast.success(`Kampanye selesai: ${res.sent} terkirim, ${res.skippedDuplicate} duplikat dilewati.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim kampanye.')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submitCampaign} className="space-y-4 rounded-lg border bg-card p-5">
      <h2 className="text-sm font-semibold">Buat Siaran Baru</h2>

      <div className="space-y-2">
        <label className="text-sm font-medium">Pilih Segmen</label>
        <div className="grid gap-2">
          {segments.map(seg => (
            <label
              key={seg.id}
              className={`flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3 text-sm ${
                segmentId === seg.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/40'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="radio"
                  name="segment"
                  checked={segmentId === seg.id}
                  onChange={() => setSegmentId(seg.id)}
                  className="mt-1"
                />
                <div>
                  <p className="font-medium">{seg.label}</p>
                  <p className="text-xs text-muted-foreground">{seg.description}</p>
                </div>
              </div>
              <Badge variant="secondary">{seg.count}</Badge>
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="camp-key">Kode Kampanye (pengunci anti-duplikat)</label>
        <input
          id="camp-key"
          type="text"
          value={campaignKey}
          onChange={e => setCampaignKey(e.target.value)}
          placeholder="Contoh: promo-ramadan-2026"
          className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="camp-msg">Isi Pesan</label>
        <textarea
          id="camp-msg"
          rows={5}
          value={messageText}
          onChange={e => setMessageText(e.target.value)}
          placeholder="Tulis pesan promo atau informasi untuk segmen terpilih…"
          className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <Button type="submit" disabled={sending || !campaignKey.trim() || !messageText.trim()}>
        <Send className="mr-1.5 h-4 w-4" />
        {sending ? 'Mengirim…' : 'Kirim Kampanye'}
      </Button>

      {lastResult && (
        <div className="rounded-md border bg-muted/40 p-3 text-xs">
          Audiens: {lastResult.audience} · Terkirim: <strong>{lastResult.sent}</strong> · Duplikat dilewati:{' '}
          {lastResult.skippedDuplicate} · Kuota/window dilewati: {lastResult.skippedQuota} · Gagal: {lastResult.failed} · Belum pasti:{' '}
          {lastResult.uncertain}
        </div>
      )}
    </form>
  )
}
