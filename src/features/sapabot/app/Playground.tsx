/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { RotateCcw, Send } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { request } from '@/ui/shared'
import { MAX_PLAYGROUND_MESSAGES, type PlaygroundMessage, type PlaygroundResult } from '../contract'

interface Turn extends PlaygroundMessage {
  meta?: Omit<PlaygroundResult, 'reply'>
}

/** "Uji Bot": a chat with the AI as customers meet it, without a customer. */
export function Playground() {
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    const next: Turn[] = [...turns, { role: 'user', content: text }]
    setTurns(next)
    setDraft('')
    setError(null)
    setSending(true)
    try {
      // The customer speaks first and last, so an odd number.
      const messages: PlaygroundMessage[] = next.slice(1 - MAX_PLAYGROUND_MESSAGES).map(({ role, content }) => ({ role, content }))
      const { reply, ...meta } = await request<PlaygroundResult>('/api/sapabot/playground', 'POST', { messages })
      setTurns([...next, { role: 'assistant', content: reply, meta }])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memanggil AI.')
      // The question goes back into the box: two in a row without an answer would confuse the next one.
      setTurns(turns)
      setDraft(text)
    } finally {
      setSending(false)
    }
  }

  return (
    <section aria-labelledby="uji-bot" className="rounded-lg border bg-card">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 id="uji-bot" className="text-sm font-semibold">Uji Bot</h2>
          <p className="text-xs text-muted-foreground">
            Bertanyalah seperti pelanggan. Uji Bot memakai pengaturan di atas dan kunci AI bisnis ini, tetapi tidak membuka Basis Pengetahuan dan
            Katalog. AI bisa keliru, jadi coba beberapa pertanyaan. Balasan otomatis dan menu dicoba
            di <Link to="/app/replies" className="underline underline-offset-2">Pratinjau Balasan Otomatis</Link>.
          </p>
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => { setTurns([]); setError(null) }} disabled={sending}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Mulai ulang
          </Button>
        )}
      </div>

      <div className="max-h-[400px] min-h-[220px] space-y-3 overflow-y-auto p-4">
        {turns.length === 0 && !error && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Kirim pesan seperti pelanggan, misalnya &ldquo;Halo, buka jam berapa?&rdquo;, untuk melihat jawaban bot.
          </p>
        )}
        {turns.map(({ role, content, meta }, i) => (
          <div key={i} className={`flex flex-col ${role === 'user' ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3.5 py-2 text-sm ${role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
              {content}
            </div>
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
        {error && <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
      </div>

      <form onSubmit={send} className="flex gap-2 border-t p-3">
        <Input value={draft} onChange={event => setDraft(event.target.value)} aria-label="Pesan uji" placeholder="Ketik pesan uji sebagai pelanggan…" disabled={sending} />
        <Button type="submit" disabled={sending || !draft.trim()}>
          <Send className="mr-1.5 h-4 w-4" />
          {sending ? 'Mengirim…' : 'Kirim'}
        </Button>
      </form>
    </section>
  )
}
