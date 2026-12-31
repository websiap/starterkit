/** @jsxImportSource react */
import { useEffect } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { RotateCcw, Send } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { request, type Workspace } from '@/ui/shared'
import type { AgentSummary, SapabotStatus } from '../contract'
import { AiBadge, AiNotice } from './AiNotice'
import { AgentTabs } from './PageTabs'
import { restart, send, useTestChat, write } from './test-chat'

/** "Uji Bot": a chat with the AI as customers meet it, without a customer. */
export default function TestBotPage() {
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data: status } = useQuery({ queryKey: ['sapabot', 'status'], queryFn: () => request<SapabotStatus>('/api/sapabot/status') })
  const { data: summary } = useQuery({ queryKey: ['sapabot', 'agent-config'], queryFn: () => request<AgentSummary>('/api/sapabot/agent/config') })
  const { turns, draft, sending, error, outdated } = useTestChat()

  // The newest message stays in view: after each one, on coming back, and when a phone's keyboard takes half the screen.
  const talking = turns.length > 0 || error !== null
  useEffect(() => {
    if (!talking) return
    const toEnd = () => window.scrollTo(0, document.documentElement.scrollHeight)
    toEnd()
    window.addEventListener('resize', toEnd)
    return () => window.removeEventListener('resize', toEnd)
  }, [talking, turns, sending, error, outdated])

  return (
    // At least the screen's height: 100dvh less the app's top bar, the page's padding, and on a phone the bottom bar (3.5rem).
    // The page scrolls, not a box in it; the input sticks above the bottom bar.
    <div className="mb-[calc(env(safe-area-inset-bottom)-3rem)] flex min-h-[calc(100dvh-8.75rem-env(safe-area-inset-bottom))] flex-col gap-4 md:-mb-6 md:min-h-[calc(100dvh-7rem)]">
      <AgentTabs />

      <PageHeader
        title="Uji Bot"
        description={<>
          Bertanyalah seperti pelanggan. Bot menjawab dari Pengaturan, Basis Pengetahuan, dan Katalog, memakai kunci AI bisnis ini. Tidak ada
          tiket, prospek, atau janji temu yang dibuat. AI bisa keliru, jadi coba beberapa pertanyaan. Balasan otomatis dan menu dicoba
          di <Link to="/app/replies" className="underline underline-offset-2">Pratinjau Balasan Otomatis</Link>.
        </>}
        actions={summary && <AiBadge ready={summary.aiReady} />}
      />

      <AiNotice status={status} summary={summary} isOwner={isOwner} />

      <section aria-label="Percakapan uji" className="flex flex-1 flex-col rounded-lg border bg-card">
        <div role="log" className="flex-1 space-y-3 p-4">
          {!talking && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Kirim pesan seperti pelanggan, misalnya &ldquo;Halo, buka jam berapa?&rdquo;, untuk melihat jawaban bot.
            </p>
          )}
          {turns.map(({ role, content, meta }, i) => (
            <div key={i} className={`flex flex-col ${role === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3.5 py-2 text-sm ${role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
                {content}
              </div>
              {meta?.noAnswer && (
                <p className="mt-1 max-w-[85%] text-xs text-destructive">
                  {meta.noAnswer === 'rounds'
                    ? 'AI berhenti sebelum memberi jawaban teks. Di percakapan sungguhan, ini dianggap gagal dan tim diberi tahu.'
                    : 'AI tidak memberi jawaban teks. Di percakapan sungguhan, ini dianggap gagal dan tim diberi tahu.'}
                </p>
              )}
              {meta && meta.instead.length > 0 && (
                <p className="mt-1 max-w-[85%] text-xs text-muted-foreground">Di percakapan sungguhan: {meta.instead.join('; ')}.</p>
              )}
              {meta && (
                <div className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                  {meta.modelId && <span>{meta.modelId}</span>}
                  <span>model {meta.tier === 'smart' ? 'pintar' : 'hemat'}{meta.downgradedByBudget && ', karena batas biaya tercapai'}</span>
                  <span>{(meta.ms / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} detik</span>
                  <span>${meta.costUsd.toFixed(5)}</span>
                  {meta.failedOver && <span className="text-warning">dijawab penyedia cadangan</span>}
                </div>
              )}
            </div>
          ))}
          {sending && <p className="text-xs text-muted-foreground">Bot sedang menjawab…</p>}
          {outdated && <p className="text-center text-xs text-muted-foreground">Pengaturan berubah sejak jawaban terakhir. Pesan berikutnya memakai yang baru.</p>}
          {error && <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
        </div>

        <form
          onSubmit={event => { event.preventDefault(); void send() }}
          className="sticky bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] flex gap-2 rounded-b-lg border-t bg-card p-3 md:bottom-0"
        >
          {turns.length > 0 && (
            <Button type="button" variant="ghost" className="px-2 sm:px-3" onClick={restart} disabled={sending} aria-label="Mulai ulang" title="Mulai ulang">
              <RotateCcw className="h-4 w-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Mulai ulang</span>
            </Button>
          )}
          {/* Not `disabled` while it waits: that would close a phone's keyboard after every message. */}
          <Input value={draft} onChange={event => write(event.target.value)} aria-label="Pesan uji" placeholder="Ketik pesan uji sebagai pelanggan…" readOnly={sending} />
          <Button type="submit" disabled={sending || !draft.trim()}>
            <Send className="mr-1.5 h-4 w-4" />
            {sending ? 'Mengirim…' : 'Kirim'}
          </Button>
        </form>
      </section>
    </div>
  )
}
