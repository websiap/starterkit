/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bot, CheckCircle2, AlertTriangle, Send, RotateCcw, Settings, Sparkles } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { PlaygroundMessage, PlaygroundResult, SapabotStatus } from '../contract'

interface TurnItem {
  role: 'user' | 'assistant'
  content: string
  meta?: Omit<PlaygroundResult, 'reply'>
}

export default function AgentPage() {
  const { data: status } = useQuery({
    queryKey: ['sapabot', 'status'],
    queryFn: () => request<SapabotStatus>('/api/sapabot/status'),
  })

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [turns, setTurns] = useState<TurnItem[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  async function runConnectionTest() {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await request<{ ok: boolean; provider?: string; modelId?: string; ms?: number; reply?: string; error?: string }>(
        '/api/admin/sapabot/ai/test',
        'POST',
        {},
      )
      if (res.ok) {
        setTestResult({
          ok: true,
          text: `Terhubung ke ${res.provider}/${res.modelId} (${res.ms} ms) — balasan: "${res.reply}"`,
        })
      } else {
        setTestResult({ ok: false, text: res.error ?? 'Koneksi AI gagal.' })
      }
    } catch (e) {
      setTestResult({ ok: false, text: e instanceof Error ? e.message : 'Gagal menguji koneksi AI.' })
    } finally {
      setTesting(false)
    }
  }

  async function sendPlayground(e: React.FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    const nextTurns: TurnItem[] = [...turns, { role: 'user', content: text }]
    setTurns(nextTurns)
    setDraft('')
    setSendError(null)
    setSending(true)
    try {
      const messages: PlaygroundMessage[] = nextTurns.map(t => ({ role: t.role, content: t.content }))
      const res = await request<PlaygroundResult>('/api/sapabot/playground', 'POST', { messages })
      const { reply, ...meta } = res
      setTurns([...nextTurns, { role: 'assistant', content: reply, meta }])
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Gagal memanggil AI.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agen Saya"
        description="Uji koneksi penyedia AI dan simulasikan percakapan pelanggan sebelum menghubungkan kanal."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={runConnectionTest} disabled={testing}>
              <Sparkles className="mr-1.5 h-4 w-4" />
              {testing ? 'Menguji…' : 'Uji koneksi AI'}
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/settings">
                <Settings className="mr-1.5 h-4 w-4" />
                Pengaturan AI
              </Link>
            </Button>
          </div>
        }
      />

      {status && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 text-sm">
          <Bot className="h-5 w-5 text-primary" />
          <span className="font-medium">{status.botName}</span>
          {status.aiConfigured ? (
            <Badge variant="success">AI siap</Badge>
          ) : (
            <Badge variant="warning">API key AI belum diisi</Badge>
          )}
          {status.botPaused && <Badge variant="warning">Bot dijeda global</Badge>}
          {status.monthlyBudgetUsd > 0 && (
            <span className="text-muted-foreground">
              Biaya bulan ini: ${status.monthSpentUsd.toFixed(4)} / ${status.monthlyBudgetUsd.toFixed(2)}
            </span>
          )}
        </div>
      )}

      {testResult && (
        <div
          className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
            testResult.ok ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-destructive/40 bg-destructive/10'
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          )}
          <span>{testResult.text}</span>
        </div>
      )}

      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Uji bot (Playground)</h2>
            <p className="text-xs text-muted-foreground">
              Menggunakan profil bisnis, gaya bahasa, pemilihan tier, dan batas biaya yang aktif di Pengaturan.
            </p>
          </div>
          {turns.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => { setTurns([]); setSendError(null) }}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Mulai ulang
            </Button>
          )}
        </div>

        <div className="max-h-[420px] min-h-[240px] space-y-3 overflow-y-auto p-4">
          {turns.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Kirim pesan seperti pelanggan (mis. &ldquo;Halo, buka jam berapa?&rdquo;) untuk melihat respons bot.
            </p>
          ) : (
            turns.map((t, i) => (
              <div key={i} className={`flex flex-col ${t.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3.5 py-2 text-sm ${
                    t.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
                  }`}
                >
                  {t.content}
                </div>
                {t.meta && (
                  <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                    <span>{t.meta.provider}/{t.meta.modelId}</span>
                    <span>tier: {t.meta.tier}</span>
                    <span>{t.meta.ms} ms</span>
                    <span>
                      {t.meta.usage.input}+{t.meta.usage.output} token (${t.meta.costUsd.toFixed(5)})
                    </span>
                    {t.meta.failedOver && <span className="text-amber-600">failover</span>}
                    {t.meta.downgradedByBudget && <span className="text-amber-600">budget guard</span>}
                  </div>
                )}
              </div>
            ))
          )}
          {sendError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {sendError}
            </div>
          )}
        </div>

        <form onSubmit={sendPlayground} className="flex gap-2 border-t p-3">
          <input
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Ketik pesan uji sebagai pelanggan…"
            disabled={sending}
            className="flex-1 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
          <Button type="submit" disabled={sending || !draft.trim()}>
            <Send className="mr-1.5 h-4 w-4" />
            {sending ? 'Mengirim…' : 'Kirim'}
          </Button>
        </form>
      </div>
    </div>
  )
}
