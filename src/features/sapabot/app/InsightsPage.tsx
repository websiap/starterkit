/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, ExternalLink, RefreshCw, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request, type Workspace } from '@/ui/shared'
import type { InsightRow } from '../contract'
import { ReportTabs } from './PageTabs'
import { Warning } from './ReplyForm'

const SENTIMENT_LABEL: Record<string, string> = {
  positive: 'Positif',
  neutral: 'Netral',
  frustrated: 'Frustrasi',
  angry: 'Marah',
}

const RESOLUTION_LABEL: Record<string, string> = {
  resolved: 'Terselesaikan',
  unresolved: 'Belum selesai',
  escalated: 'Dieskalasi',
  abandoned: 'Ditinggalkan',
}

export default function InsightsPage() {
  /** An analysis spends the owner's AI key: the Tim CS reads what came of it. */
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'insights'],
    queryFn: () => request<{ items: InsightRow[]; pending: number; nightlyAnalysis: boolean; noAi: string | null }>('/api/sapabot/insights'),
  })
  const [running, setRunning] = useState(false)

  async function analyzeNow() {
    setRunning(true)
    try {
      const res = await request<{ analyzed: number; pending: number; problem: string | null }>(
        '/api/sapabot/insights/analyze',
        'POST',
        {},
      )
      const result = `${res.analyzed} percakapan dinilai (${res.pending} tersisa).`
      if (res.problem) toast.warning(`${result} Sebagian belum: ${res.problem}`)
      else toast.success(`Analisis selesai: ${result}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menjalankan analisis.')
    } finally {
      setRunning(false)
    }
  }

  const items = data?.items ?? []
  const pending = data?.pending ?? 0

  return (
    <div className="space-y-6">
      <ReportTabs />

      <PageHeader
        title="Wawasan Percakapan"
        description="Penilaian AI atas jawaban bot, sentimen pelanggan, celah Basis Pengetahuan, dan peluang penjualan."
        actions={isOwner && (
          <Button size="sm" onClick={analyzeNow} disabled={running}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            {running ? 'Menganalisis…' : `Analisis sekarang${pending > 0 ? ` (${pending})` : ''}`}
          </Button>
        )}
      />

      {data?.noAi && <Warning>Analisis tidak bisa berjalan sekarang. {data.noAi}</Warning>}

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat wawasan…</div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="Belum ada hasil analisis"
          description={data?.nightlyAnalysis
            ? `Percakapan yang diam minimal 3 jam dinilai setiap malam.${isOwner ? ' Tidak mau menunggu? Tekan "Analisis sekarang".' : ''}`
            : isOwner
              ? 'Tekan "Analisis sekarang" untuk menilai percakapan yang diam minimal 3 jam. Kalau mau otomatis setiap malam, nyalakan di Perbaikan Otomatis.'
              : 'Hasilnya muncul di sini setelah Pemilik menjalankan analisis.'}
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {items.map(item => (
            <div key={item.conversation_id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.display_name || item.conversation_id}</span>
                  <Badge variant={item.sentiment === 'positive' ? 'success' : item.sentiment === 'neutral' ? 'secondary' : 'warning'}>
                    {SENTIMENT_LABEL[item.sentiment] ?? item.sentiment}
                  </Badge>
                  <Badge variant="outline">{RESOLUTION_LABEL[item.resolution] ?? item.resolution}</Badge>
                  <Badge variant="secondary">Skor bot: {item.bot_score}/5</Badge>
                  {item.sale_opportunity && (
                    <Badge variant="success">
                      <Sparkles className="mr-1 h-3 w-3" />
                      Peluang jual
                    </Badge>
                  )}
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/app/inbox?c=${encodeURIComponent(item.conversation_id)}`}>
                    <ExternalLink className="mr-1 h-3.5 w-3.5" />
                    Chat
                  </Link>
                </Button>
              </div>
              <p className="text-sm">{item.summary}</p>
              {item.missed_kb && (
                <p className="rounded bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
                  Celah KB: &ldquo;{item.missed_kb}&rdquo;
                </p>
              )}
              {item.topics.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {item.topics.map(t => (
                    <Badge key={t} variant="secondary" className="text-[11px]">{t}</Badge>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
