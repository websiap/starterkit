/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import type { AgentBehaviorConfig, PlaygroundMessage, PlaygroundResult, SapabotStatus } from '../contract'

interface AgentConfigPayload {
  behavior: AgentBehaviorConfig
  followupEnabled: boolean
  ai: {
    provider: string
    baseUrl: string
    hasApiKey: boolean
    modelFast: string
    modelSmart: string
    modelOverride: string
    temperature: number
    monthlyBudgetUsd: number
    fallbackProvider: string
    hasFallbackApiKey: boolean
  }
  allTools: string[]
}

const TOOL_META: Record<string, { label: string; hint: string }> = {
  searchKb: { label: 'Cari KB', hint: 'Mencari jawaban di Basis Pengetahuan sebelum membalas' },
  catalogQuery: { label: 'Cari Katalog', hint: 'Mencari produk/jasa dan harga dari Katalog' },
  captureLead: { label: 'Catat Prospek', hint: 'Menyimpan data calon pelanggan yang berminat' },
  scheduleAppointment: { label: 'Jadwal Cal.com', hint: 'Cek slot kosong dan booking jadwal Cal.com' },
  handoffHuman: { label: 'Eskalasi Tim', hint: 'Membuat tiket dan mengirim alert ke pemilik' },
  pauseBot: { label: 'Jeda Bot', hint: 'Menghentikan balasan bot sementara pada percakapan' },
  snoozeUser: { label: 'Snooze', hint: 'Mengistirahatkan percakapan sesuai permintaan pelanggan' },
}

interface TurnItem {
  role: 'user' | 'assistant'
  content: string
  meta?: Omit<PlaygroundResult, 'reply'>
}

type NodeDrawer = null | 'buffer' | 'brain' | 'model' | 'reply'

export default function AgentPage() {
  const { data: status } = useQuery({
    queryKey: ['sapabot', 'status'],
    queryFn: () => request<SapabotStatus>('/api/sapabot/status'),
  })
  const { data: agentCfg } = useQuery({
    queryKey: ['sapabot', 'agent-config'],
    queryFn: () => request<AgentConfigPayload>('/api/sapabot/agent/config'),
  })

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [turns, setTurns] = useState<TurnItem[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  // Inline node editing drawer state
  const [drawer, setDrawer] = useState<NodeDrawer>(null)
  const [savingNode, setSavingNode] = useState(false)

  // Node 1: Buffer + Followup
  const [bufferSeconds, setBufferSeconds] = useState('15')
  const [followupEnabled, setFollowupEnabled] = useState(false)

  // Node 2: Brain & Persona
  const [botName, setBotName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [niche, setNiche] = useState('umum')
  const [tone, setTone] = useState('ramah')
  const [botLanguage, setBotLanguage] = useState('id')
  const [businessContext, setBusinessContext] = useState('')
  const [customInstructions, setCustomInstructions] = useState('')
  const [escalationKeywords, setEscalationKeywords] = useState('')

  // Node 3: Model AI
  const [aiProvider, setAiProvider] = useState('auto')
  const [aiBaseUrl, setAiBaseUrl] = useState('')
  const [aiApiKey, setAiApiKey] = useState('')
  const [aiModelFast, setAiModelFast] = useState('')
  const [aiModelSmart, setAiModelSmart] = useState('')
  const [aiModelOverride, setAiModelOverride] = useState('auto')
  const [aiTemperature, setAiTemperature] = useState('0.4')

  // Node 4: Reply chunks
  const [maxChunks, setMaxChunks] = useState('3')
  const [interChunkDelayMs, setInterChunkDelayMs] = useState('800')

  const bufferDirty = Boolean(
    agentCfg && (bufferSeconds !== String(agentCfg.behavior.bufferSeconds) || followupEnabled !== agentCfg.followupEnabled),
  )
  const brainDirty = Boolean(
    agentCfg &&
      (botName !== agentCfg.behavior.botName ||
        businessName !== agentCfg.behavior.businessName ||
        niche !== agentCfg.behavior.niche ||
        tone !== agentCfg.behavior.tone ||
        botLanguage !== agentCfg.behavior.botLanguage ||
        businessContext !== agentCfg.behavior.businessContext ||
        customInstructions !== agentCfg.behavior.customInstructions ||
        escalationKeywords !== agentCfg.behavior.escalationKeywords.join(', ')),
  )
  const modelDirty = Boolean(
    agentCfg &&
      (aiProvider !== agentCfg.ai.provider ||
        aiBaseUrl !== agentCfg.ai.baseUrl ||
        aiApiKey.trim() !== '' ||
        aiModelFast !== agentCfg.ai.modelFast ||
        aiModelSmart !== agentCfg.ai.modelSmart ||
        aiModelOverride !== agentCfg.ai.modelOverride ||
        aiTemperature !== String(agentCfg.ai.temperature)),
  )
  const replyDirty = Boolean(
    agentCfg &&
      (maxChunks !== String(agentCfg.behavior.maxChunks) ||
        interChunkDelayMs !== String(agentCfg.behavior.interChunkDelayMs)),
  )

  function openNode(kind: Exclude<NodeDrawer, null>) {
    if (!agentCfg) return
    const b = agentCfg.behavior
    const a = agentCfg.ai
    if (kind === 'buffer') {
      setBufferSeconds(String(b.bufferSeconds))
      setFollowupEnabled(agentCfg.followupEnabled)
    } else if (kind === 'brain') {
      setBotName(b.botName)
      setBusinessName(b.businessName)
      setNiche(b.niche)
      setTone(b.tone)
      setBotLanguage(b.botLanguage)
      setBusinessContext(b.businessContext)
      setCustomInstructions(b.customInstructions)
      setEscalationKeywords(b.escalationKeywords.join(', '))
    } else if (kind === 'model') {
      setAiProvider(a.provider)
      setAiBaseUrl(a.baseUrl)
      setAiApiKey('')
      setAiModelFast(a.modelFast)
      setAiModelSmart(a.modelSmart)
      setAiModelOverride(a.modelOverride)
      setAiTemperature(String(a.temperature))
    } else if (kind === 'reply') {
      setMaxChunks(String(b.maxChunks))
      setInterChunkDelayMs(String(b.interChunkDelayMs))
    }
    setDrawer(kind)
  }

  async function saveNode() {
    if (!drawer) return
    setSavingNode(true)
    try {
      if (drawer === 'buffer') {
        await request('/api/admin/settings/sapabot', 'PUT', {
          changes: {
            'sapabot.bufferSeconds': Number(bufferSeconds) || 15,
            'sapabot.followupEnabled': followupEnabled,
          },
        })
      } else if (drawer === 'brain') {
        await request('/api/admin/settings/sapabot', 'PUT', {
          changes: {
            'sapabot.botName': botName.trim() || 'SapaBot',
            'sapabot.businessName': businessName.trim(),
            'sapabot.niche': niche,
            'sapabot.tone': tone,
            'sapabot.botLanguage': botLanguage,
            'sapabot.businessContext': businessContext.trim(),
            'sapabot.customInstructions': customInstructions.trim(),
            'sapabot.escalationKeywords': escalationKeywords.trim(),
          },
        })
      } else if (drawer === 'model') {
        const changes: Record<string, unknown> = {
          'sapabot.aiProvider': aiProvider,
          'sapabot.aiBaseUrl': aiBaseUrl.trim(),
          'sapabot.aiModelFast': aiModelFast.trim(),
          'sapabot.aiModelSmart': aiModelSmart.trim(),
          'sapabot.aiModelOverride': aiModelOverride,
          'sapabot.aiTemperature': Number(aiTemperature),
        }
        if (aiApiKey.trim()) changes['sapabot.aiApiKey'] = aiApiKey.trim()
        await request('/api/admin/settings/sapabot-ai', 'PUT', { changes })
      } else if (drawer === 'reply') {
        await request('/api/admin/settings/sapabot', 'PUT', {
          changes: {
            'sapabot.maxChunks': Number(maxChunks) || 3,
            'sapabot.interChunkDelayMs': Number(interChunkDelayMs) || 800,
          },
        })
      }
      toast.success('Konfigurasi agen disimpan.')
      setDrawer(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.')
    } finally {
      setSavingNode(false)
    }
  }

  async function toggleGlobalPause() {
    if (!status) return
    try {
      await request('/api/sapabot/agent/pause', 'POST', { paused: !status.botPaused })
      toast.success(status.botPaused ? 'SapaBot diaktifkan kembali.' : 'SapaBot dijeda secara global.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status jeda.')
    }
  }

  async function toggleTool(tool: string) {
    try {
      await request('/api/sapabot/agent/tools/toggle', 'POST', { tool })
      toast.success(`Tool "${TOOL_META[tool]?.label ?? tool}" diperbarui.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status tool.')
    }
  }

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
        description="Klik node mana saja pada alur kerja untuk mengatur perilaku bot secara langsung, lalu uji di Playground."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={runConnectionTest} disabled={testing}>
              <Sparkles className="mr-1.5 h-4 w-4" />
              {testing ? 'Menguji…' : 'Uji Koneksi AI'}
            </Button>
            {status && (
              <Button size="sm" variant={status.botPaused ? 'default' : 'outline'} onClick={toggleGlobalPause}>
                {status.botPaused ? (
                  <><Play className="mr-1.5 h-3.5 w-3.5" />Aktifkan Bot</>
                ) : (
                  <><Pause className="mr-1.5 h-3.5 w-3.5" />Jeda Global</>
                )}
              </Button>
            )}
          </div>
        }
      />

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

      {agentCfg && (
        <div className="space-y-4 rounded-lg border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold">Alur Kerja Agen (Klik untuk Edit)</h2>
              {status?.aiConfigured ? (
                <Badge variant="success">AI siap</Badge>
              ) : (
                <Badge variant="warning">API key belum diisi</Badge>
              )}
            </div>
            <span className="text-xs text-muted-foreground">Perubahan langsung berlaku tanpa pindah halaman</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => openNode('buffer')}
              className="group rounded-md border bg-muted/30 px-3.5 py-2.5 text-left transition hover:border-primary hover:bg-primary/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">1. Buffer</p>
                <Pencil className="h-3 w-3 opacity-40 group-hover:opacity-100" />
              </div>
              <p className="text-muted-foreground">
                {agentCfg.behavior.bufferSeconds} detik · Follow-up {agentCfg.followupEnabled ? 'aktif' : 'off'}
              </p>
            </button>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <button
              type="button"
              onClick={() => openNode('brain')}
              className="group rounded-md border bg-muted/30 px-3.5 py-2.5 text-left transition hover:border-primary hover:bg-primary/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">2. Otak & Profil</p>
                <Pencil className="h-3 w-3 opacity-40 group-hover:opacity-100" />
              </div>
              <p className="text-muted-foreground">
                {agentCfg.behavior.botName} · {agentCfg.behavior.tone} · {agentCfg.behavior.niche}
              </p>
            </button>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <button
              type="button"
              onClick={() => openNode('model')}
              className="group rounded-md border bg-muted/30 px-3.5 py-2.5 text-left transition hover:border-primary hover:bg-primary/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">3. Model AI</p>
                <Pencil className="h-3 w-3 opacity-40 group-hover:opacity-100" />
              </div>
              <p className="text-muted-foreground">
                {agentCfg.ai.provider} · tier {agentCfg.ai.modelOverride}
              </p>
            </button>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <button
              type="button"
              onClick={() => openNode('reply')}
              className="group rounded-md border bg-muted/30 px-3.5 py-2.5 text-left transition hover:border-primary hover:bg-primary/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">4. Balasan</p>
                <Pencil className="h-3 w-3 opacity-40 group-hover:opacity-100" />
              </div>
              <p className="text-muted-foreground">
                Maks {agentCfg.behavior.maxChunks} gelembung · {agentCfg.behavior.interChunkDelayMs} ms
              </p>
            </button>
          </div>

          <div className="space-y-1.5 pt-1">
            <p className="text-xs font-medium text-muted-foreground">
              Kemampuan (Tools) aktif — klik untuk menyalakan/mematikan:
            </p>
            <div className="flex flex-wrap gap-2">
              {agentCfg.allTools.map(tool => {
                const disabled = agentCfg.behavior.disabledTools.includes(tool)
                const meta = TOOL_META[tool]
                return (
                  <Button
                    key={tool}
                    size="sm"
                    variant={disabled ? 'outline' : 'secondary'}
                    onClick={() => toggleTool(tool)}
                    title={meta?.hint ?? tool}
                    className={disabled ? 'opacity-50 line-through' : ''}
                  >
                    <Wrench className="mr-1.5 h-3.5 w-3.5" />
                    {meta?.label ?? tool}
                  </Button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Playground */}
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Uji Bot (Playground)</h2>
            <p className="text-xs text-muted-foreground">
              Simulasikan chat pelanggan menggunakan profil bisnis, gaya bahasa, dan model AI yang aktif. Hanya menguji AI:
              coba balasan otomatis dan menu di <Link to="/app/replies" className="underline underline-offset-2">Pratinjau Balasan Otomatis</Link>.
            </p>
          </div>
          {turns.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => { setTurns([]); setSendError(null) }}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Mulai ulang
            </Button>
          )}
        </div>

        <div className="max-h-[400px] min-h-[220px] space-y-3 overflow-y-auto p-4">
          {turns.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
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

      {/* Inline Node Drawers */}
      <FormSheet
        open={drawer === 'buffer'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Atur Buffer & Follow-up"
        description="Menggabungkan pesan beruntun pelanggan sebelum diproses AI."
        dirty={bufferDirty}
        busy={savingNode}
        onSubmit={saveNode}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="node-buf">Jeda gabung pesan (1–60 detik)</label>
            <input
              id="node-buf"
              type="number"
              min={1}
              max={60}
              value={bufferSeconds}
              onChange={e => setBufferSeconds(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={followupEnabled}
              onChange={e => setFollowupEnabled(e.target.checked)}
            />
            Aktifkan tindak lanjut (follow-up) otomatis untuk prospek hangat (3–20 jam)
          </label>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'brain'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Otak & Profil Bisnis"
        description="Identitas, gaya bahasa, dan konteks utama yang selalu diketahui SapaBot."
        dirty={brainDirty}
        busy={savingNode}
        onSubmit={saveNode}
        wide
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="b-bot">Nama Asisten</label>
              <input id="b-bot" type="text" value={botName} onChange={e => setBotName(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="b-biz">Nama Bisnis</label>
              <input id="b-biz" type="text" value={businessName} onChange={e => setBusinessName(e.target.value)} placeholder="Contoh: Kopi Nusantara" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="b-niche">Bidang Usaha</label>
              <select id="b-niche" value={niche} onChange={e => setNiche(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-2 text-sm">
                <option value="umum">Umum / Toko</option>
                <option value="kuliner">Kuliner / Kafe</option>
                <option value="klinik">Klinik / Kesehatan</option>
                <option value="properti">Properti</option>
                <option value="jasa">Jasa / Agensi</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="b-tone">Gaya Bahasa</label>
              <select id="b-tone" value={tone} onChange={e => setTone(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-2 text-sm">
                <option value="ramah">Ramah</option>
                <option value="profesional">Profesional</option>
                <option value="santai">Santai</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="b-lang">Bahasa</label>
              <select id="b-lang" value={botLanguage} onChange={e => setBotLanguage(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-2 text-sm">
                <option value="id">Indonesia</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="b-ctx">Profil & Konteks Bisnis</label>
            <textarea id="b-ctx" rows={5} value={businessContext} onChange={e => setBusinessContext(e.target.value)} placeholder="Jam buka, alamat, layanan utama, kebijakan pengiriman…" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="b-inst">Instruksi Tambahan</label>
            <textarea id="b-inst" rows={3} value={customInstructions} onChange={e => setCustomInstructions(e.target.value)} placeholder="Contoh: Selalu tanyakan kota tujuan untuk cek ongkir." className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="b-esc">Kata Kunci Eskalasi (pisahkan koma)</label>
            <input id="b-esc" type="text" value={escalationKeywords} onChange={e => setEscalationKeywords(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'model'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Penyedia & Model AI"
        description="Gunakan API key Anda sendiri (Anthropic, OpenAI / kompatibel, atau xAI)."
        dirty={modelDirty}
        busy={savingNode}
        onSubmit={saveNode}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="m-prov">Penyedia AI Utama</label>
            <select id="m-prov" value={aiProvider} onChange={e => setAiProvider(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-2 text-sm">
              <option value="auto">Otomatis</option>
              <option value="anthropic">Anthropic (Claude)</option>
              <option value="openai">OpenAI / Kompatibel</option>
              <option value="xai">xAI (Grok)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="m-url">Base URL (opsional)</label>
            <input id="m-url" type="url" value={aiBaseUrl} onChange={e => setAiBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="m-key">
              API Key Utama {agentCfg?.ai.hasApiKey && <Badge variant="success" className="ml-1 text-[10px]">Tersimpan</Badge>}
            </label>
            <input id="m-key" type="password" value={aiApiKey} onChange={e => setAiApiKey(e.target.value)} placeholder={agentCfg?.ai.hasApiKey ? 'Kosongkan untuk pertahankan key lama' : 'sk-…'} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="m-fast">Model Hemat (opsional)</label>
              <input id="m-fast" type="text" value={aiModelFast} onChange={e => setAiModelFast(e.target.value)} placeholder="default penyedia" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="m-smart">Model Pintar (opsional)</label>
              <input id="m-smart" type="text" value={aiModelSmart} onChange={e => setAiModelSmart(e.target.value)} placeholder="default penyedia" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="m-ov">Mode Tier</label>
              <select id="m-ov" value={aiModelOverride} onChange={e => setAiModelOverride(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-2 text-sm">
                <option value="auto">Otomatis</option>
                <option value="fast">Selalu hemat</option>
                <option value="smart">Selalu pintar</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="m-temp">Temperature (0–1)</label>
              <input id="m-temp" type="number" step="0.1" min={0} max={1} value={aiTemperature} onChange={e => setAiTemperature(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={drawer === 'reply'}
        onOpenChange={open => { if (!open) setDrawer(null) }}
        title="Gaya Pengiriman Balasan"
        description="Pecah jawaban panjang menjadi beberapa gelembung chat agar terasa natural."
        dirty={replyDirty}
        busy={savingNode}
        onSubmit={saveNode}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="r-chunks">Maksimum gelembung (1–5)</label>
            <input id="r-chunks" type="number" min={1} max={5} value={maxChunks} onChange={e => setMaxChunks(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="r-delay">Jeda antar gelembung (0–5000 ms)</label>
            <input id="r-delay" type="number" min={0} max={5000} step={100} value={interChunkDelayMs} onChange={e => setInterChunkDelayMs(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          </div>
        </div>
      </FormSheet>
    </div>
  )
}
