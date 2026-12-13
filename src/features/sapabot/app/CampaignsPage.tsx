/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Megaphone, Send } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { CampaignResult, SegmentId, SegmentSummary } from '../campaigns'

interface CampaignsPayload {
  segments: SegmentSummary[]
  sentLast24h: number
  dailyCap: number
  recent: { campaign_key: string; total_sent: number; last_sent_at: number }[]
}

export default function CampaignsPage() {
  const { data } = useQuery({
    queryKey: ['sapabot', 'campaigns'],
    queryFn: () => request<CampaignsPayload>('/api/sapabot/campaigns'),
  })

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
      toast.success(`Kampanye selesai: ${res.sent} terkirim, ${res.skippedDuplicate} duplikat dilewati.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim kampanye.')
    } finally {
      setSending(false)
    }
  }

  const segments = data?.segments ?? []
  const recent = data?.recent ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kampanye & Siaran"
        description="Kirim pesan terarah ke segmen pelanggan dengan pengunci anti-duplikat dan batas aman harian."
      />

      {data && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 text-sm">
          <Megaphone className="h-4 w-4 text-primary" />
          <span>Kuota 24 jam terakhir:</span>
          <Badge variant={data.sentLast24h >= data.dailyCap ? 'warning' : 'success'}>
            {data.sentLast24h} / {data.dailyCap} pesan
          </Badge>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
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
              {lastResult.skippedDuplicate} · Kuota/window dilewati: {lastResult.skippedQuota} · Gagal: {lastResult.failed}
            </div>
          )}
        </form>

        <div className="rounded-lg border bg-card p-5">
          <h2 className="mb-3 text-sm font-semibold">Riwayat Kampanye</h2>
          {recent.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="Belum ada kampanye"
              description="Riwayat pengiriman kampanye akan tampil di sini."
            />
          ) : (
            <div className="divide-y">
              {recent.map(r => (
                <div key={r.campaign_key} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{r.campaign_key}</p>
                    <p className="text-xs text-muted-foreground">{new Date(r.last_sent_at).toLocaleString('id-ID')}</p>
                  </div>
                  <Badge variant="secondary">{r.total_sent} terkirim</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
