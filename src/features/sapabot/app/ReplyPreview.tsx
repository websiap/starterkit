/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { List, RotateCcw, Send } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { send } from '@/ui/shared'
import { numberedText, type AutoRow, type AutoSend } from '../auto/decide'
import type { PreviewInput, PreviewResult, PreviewState } from '../auto/preview'
import { LIST_BUTTON, whatsAppMenu } from '../channels/whatsapp-menu'
import type { ChannelId } from '../contract'

type Line = { from: 'customer' | 'note' | 'error'; text: string } | { from: 'bot'; send: AutoSend }

const NOTES: Record<NonNullable<PreviewResult['next']>, string> = {
  ai: 'Diteruskan ke AI',
  human: 'Memanggil tim',
  paused: 'Bot diam selama 1 jam, tim yang membalas',
}

/** Not `request`: that would load the list again after every message, as after a change. */
async function ask(input: PreviewInput): Promise<PreviewResult> {
  const response = await send('/api/sapabot/auto-replies/preview', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  const data = await response.json().catch(() => null) as (PreviewResult & { error?: string }) | null
  if (!response.ok || !data) throw new Error(data?.error || 'Permintaan gagal. Coba lagi.')
  return data
}

/** A chat with the saved replies and menus, as a customer who exists only here. */
export function ReplyPreview() {
  const [channel, setChannel] = useState<ChannelId>('telegram')
  const [includeOff, setIncludeOff] = useState(false)
  const [lines, setLines] = useState<Line[]>([])
  const [state, setState] = useState<PreviewState | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const chat = useRef<HTMLDivElement>(null)

  useEffect(() => { chat.current?.scrollTo({ top: chat.current.scrollHeight }) }, [lines])

  async function say(text: string, press?: string) {
    if (busy || !text.trim()) return
    setBusy(true)
    setLines(before => [...before, { from: 'customer', text }])
    try {
      const { sends, next, state: after } = await ask({ channel, text, press, includeOff, state })
      setState(after)
      setLines(before => [
        ...before, ...sends.map(send => ({ from: 'bot' as const, send })), ...(next ? [{ from: 'note' as const, text: NOTES[next] }] : []),
      ])
    } catch (error) {
      setLines(before => [...before, { from: 'error', text: error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.' }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="preview-title" className="flex flex-col rounded-lg border bg-card lg:sticky lg:top-18">
      <div className="space-y-3 border-b p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="preview-title" className="font-semibold">Pratinjau</h2>
          <Button variant="outline" size="sm" onClick={() => { setLines([]); setState(null) }} disabled={busy || lines.length === 0}>
            <RotateCcw />
            Mulai lagi
          </Button>
        </div>
        <Tabs value={channel} onValueChange={value => setChannel(value as ChannelId)}>
          <TabsList className="w-full">
            <TabsTrigger value="telegram">Telegram</TabsTrigger>
            <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger>
            <TabsTrigger value="gowa">GOWA</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div ref={chat} role="log" aria-label="Percakapan pratinjau" className="h-96 space-y-3 overflow-y-auto overscroll-contain bg-muted/30 p-4">
        {lines.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Tulis sebagai pelanggan baru, misalnya &ldquo;Halo&rdquo;. Tidak ada yang disimpan atau dikirim, dan AI tidak dipanggil.
          </p>
        )}
        {lines.map((line, index) =>
          line.from === 'bot' ? (
            <BotMessage key={index} message={line.send} channel={channel} onPress={row => void say(row.label, row.ref)} />
          ) : line.from === 'customer' ? (
            <div key={index} className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground">
              {line.text}
            </div>
          ) : (
            <p key={index} className={`text-center text-xs ${line.from === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{line.text}</p>
          ),
        )}
      </div>

      <form
        className="flex gap-2 border-t p-3"
        onSubmit={event => {
          event.preventDefault()
          if (busy || !draft.trim()) return
          void say(draft.trim())
          setDraft('')
        }}
      >
        <Input value={draft} onChange={event => setDraft(event.target.value)} maxLength={4096} placeholder="Ketik sebagai pelanggan" aria-label="Ketik sebagai pelanggan" />
        <Button type="submit" size="icon" className="shrink-0" aria-label="Kirim" disabled={busy || !draft.trim()}><Send /></Button>
      </form>
      <label className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm">
        Sertakan yang nonaktif
        <Switch checked={includeOff} onCheckedChange={setIncludeOff} />
      </label>
    </section>
  )
}

/** A message of the bot as the channel shows it: buttons under it, a list behind a button, or numbered lines. */
function BotMessage({ message, channel, onPress }: { message: AutoSend; channel: ChannelId; onPress: (row: AutoRow) => void }) {
  const [open, setOpen] = useState(false)
  const { rows } = message
  const bubble = 'rounded-lg border bg-background px-3 py-2 text-sm break-words whitespace-pre-wrap'
  if (channel === 'gowa' || rows.length === 0) return <div className={`w-fit max-w-[85%] ${bubble}`}>{numberedText(message)}</div>

  const isList = channel === 'whatsapp' && whatsAppMenu({ body: message.text, rows }).type === 'list'
  return (
    <div className="w-[85%] space-y-1">
      <div className={bubble}>{message.text}</div>
      {isList && (
        <Button variant="outline" size="sm" className="w-full" aria-expanded={open} onClick={() => setOpen(!open)}><List />{LIST_BUTTON}</Button>
      )}
      {(!isList || open) && rows.map(row => (
        <Button key={row.ref} variant={isList ? 'ghost' : 'outline'} size="sm" className={`w-full ${isList ? 'justify-start' : ''}`} onClick={() => onPress(row)}>
          {row.key}. {row.label}
        </Button>
      ))}
    </div>
  )
}
