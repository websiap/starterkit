/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, Moon, RefreshCw, Sun, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { PING, type ItemStatus, type KioskKitchenQueue, type LiveNotice, type QueueItem } from '../contract'
import { SERVICE_TYPE_LABELS } from '../app/cashier/labels'
import { timeOf } from '../app/fulfillment/status'
import { useWakeLock } from './useWakeLock'

type KitchenCard = {
  key: string
  billNumber: string
  serviceType: QueueItem['serviceType']
  tableLabel: string | null
  customerName: string
  stationName: string | null
  sentAt: string | null
  items: QueueItem[]
}

const LATE = [10, 20] as const
const MUTE_KEY = 'resto.kiosk.kitchen.muted'
const THEME_KEY = 'resto.kiosk.kitchen.theme'

function cardsOf(items: QueueItem[]): KitchenCard[] {
  const cards = new Map<string, KitchenCard>()
  for (const i of items) {
    const key = `${i.billId}:${i.stationId ?? 0}`
    let card = cards.get(key)
    if (!card) cards.set(key, card = { key, billNumber: i.billNumber, serviceType: i.serviceType, tableLabel: i.tableLabel, customerName: i.customerName, stationName: i.stationName, sentAt: i.sentAt, items: [] })
    card.items.push(i)
  }
  return [...cards.values()]
}

const where = (c: KitchenCard) => c.serviceType === 'TAKEAWAY' ? SERVICE_TYPE_LABELS.TAKEAWAY : c.tableLabel ? `Meja ${c.tableLabel}` : 'Tanpa meja'
const minutesSince = (iso: string | null, now: number) => iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : 0

function Age({ sentAt, now }: { sentAt: string | null; now: number }) {
  const minutes = minutesSince(sentAt, now)
  if (minutes >= LATE[1]) return <Badge variant="destructive">Terlambat · {minutes} mnt</Badge>
  if (minutes >= LATE[0]) return <Badge className="bg-amber-500 text-white hover:bg-amber-500">Lama · {minutes} mnt</Badge>
  return <span className="text-xs text-muted-foreground">{minutes} mnt · {timeOf(sentAt)}</span>
}

function actionOf(card: KitchenCard, twoStep: boolean): { to: ItemStatus; label: string; items: QueueItem[] } {
  if (!twoStep) return { to: 'READY', label: 'Selesai', items: card.items }
  const fresh = card.items.filter((i) => i.status === 'SENT')
  return fresh.length ? { to: 'IN_PREP', label: 'Mulai', items: fresh } : { to: 'READY', label: 'Siap', items: card.items }
}

function useNewCardSound(keys: string | undefined, muted: boolean) {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (keys === undefined) return
    const now = new Set(keys ? keys.split(',') : [])
    const fresh = seen.current !== null && [...now].some((k) => !seen.current!.has(k))
    seen.current = now
    if (!fresh || muted) return
    try {
      const audio = new AudioContext()
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.frequency.value = 880
      gain.gain.setValueAtTime(0.2, audio.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4)
      tone.connect(gain).connect(audio.destination)
      tone.onended = () => void audio.close()
      tone.start()
      tone.stop(audio.currentTime + 0.4)
    } catch { /* audio unavailable */ }
  }, [keys, muted])
}

export default function KitchenDisplay({ screenName, outletName, outletCode, onRevoked }: {
  screenName: string
  outletName: string
  outletCode: string
  onRevoked: () => void
}) {
  const [queue, setQueue] = useState<KioskKitchenQueue | null>(null)
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })
  const [dark, setDark] = useState(() => { try { return localStorage.getItem(THEME_KEY) === 'dark' } catch { return false } })
  const [fullscreen, setFullscreen] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useWakeLock()
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    return () => { document.documentElement.classList.remove('dark') }
  }, [dark])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/kiosk/kitchen/queue', { cache: 'no-store' })
      if (res.status === 401) { onRevoked(); return }
      const body = await res.json() as KioskKitchenQueue & { error?: string }
      if (!res.ok) { setError(body.error ?? 'Gagal memuat antrean dapur.'); return }
      setQueue(body)
      setError('')
    } catch {
      setError('Tidak dapat terhubung ke server.')
    }
  }, [onRevoked])

  useEffect(() => { void load() }, [load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const t = setInterval(() => { if (!live) void load() }, 15_000)
    return () => clearInterval(t)
  }, [live, load])

  useEffect(() => {
    let closed = false
    let socket: WebSocket | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let delay = 1000

    function connect() {
      if (closed) return
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${location.host}/api/kiosk/live`)
      socket = ws
      ws.onopen = () => {
        setLive(true)
        delay = 1000
        void load()
        pingTimer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(PING) }, 25_000)
      }
      ws.onmessage = (event) => {
        if (typeof event.data !== 'string' || event.data === 'pong') return
        try {
          const notice = JSON.parse(event.data) as LiveNotice
          if (notice.kinds?.includes('queue')) void load()
        } catch { void load() }
      }
      ws.onclose = (event) => {
        setLive(false)
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
        if (closed) return
        if (event.code === 4001) { onRevoked(); return }
        reconnectTimer = setTimeout(connect, delay)
        delay = Math.min(delay * 2, 15_000)
      }
      ws.onerror = () => { ws.close() }
    }

    connect()
    return () => {
      closed = true
      if (pingTimer) clearInterval(pingTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      socket?.close()
    }
  }, [load, onRevoked])

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const cards = queue ? cardsOf(queue.items) : undefined
  useNewCardSound(cards?.map((c) => c.key).join(','), muted)
  const twoStep = queue?.twoStepKitchen ?? false

  async function advance(card: KitchenCard, to: ItemStatus, items: QueueItem[]) {
    setBusy((b) => new Set(b).add(card.key))
    try {
      const res = await fetch('/api/kiosk/kitchen/advance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, items: items.map((i) => ({ id: i.id, from: i.status })) }),
      })
      if (res.status === 401) { onRevoked(); return }
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string }
        toast.error(body.error ?? 'Gagal mengubah status pesanan.')
      } else {
        toast.success(to === 'IN_PREP' ? `${where(card)}: mulai dibuat.` : `${where(card)}: selesai.`)
      }
      await load()
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setBusy((b) => { const n = new Set(b); n.delete(card.key); return n })
      setNow(Date.now())
    }
  }

  const toggleSound = () => setMuted((m) => {
    const next = !m
    try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* ignore */ }
    return next
  })

  const toggleTheme = () => setDark((d) => {
    const next = !d
    try { localStorage.setItem(THEME_KEY, next ? 'dark' : 'light') } catch { /* ignore */ }
    return next
  })

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.()
  }

  const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date(now))
  const columns = twoStep
    ? [
      { id: 'new', title: 'Baru masuk', cards: cards?.filter((c) => c.items.some((i) => i.status === 'SENT')) ?? [] },
      { id: 'prep', title: 'Sedang dibuat', cards: cards?.filter((c) => c.items.every((i) => i.status === 'IN_PREP')) ?? [] },
    ]
    : [{ id: 'all', title: 'Antrean dapur', cards: cards ?? [] }]

  return <div className="flex min-h-screen flex-col bg-background text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-semibold leading-tight">{queue?.screenName ?? screenName}</h1>
          <p className="text-xs text-muted-foreground">{queue?.outletName ?? outletName} · {queue?.outletCode ?? outletCode}{queue?.stations.length ? ` · ${queue.stations.map((s) => s.name).join(', ')}` : ''}</p>
        </div>
        <Badge variant={live ? 'default' : 'secondary'} className="gap-1">
          {live ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
          {live ? 'Terhubung' : 'Menghubungkan…'}
        </Badge>
      </div>
      <div className="flex items-center gap-2">
        <span className="font-mono text-lg font-semibold tabular-nums">{clock}</span>
        <Button variant="outline" size="icon" onClick={() => void load()} aria-label="Muat ulang"><RefreshCw className="size-4" /></Button>
        <Button variant="outline" size="icon" onClick={toggleSound} aria-label={muted ? 'Nyalakan bunyi' : 'Matikan bunyi'}>
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </Button>
        <Button variant="outline" size="icon" onClick={toggleTheme} aria-label={dark ? 'Mode terang' : 'Mode gelap'}>
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <Button variant="outline" size="icon" onClick={toggleFullscreen} aria-label={fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}>
          {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
      </div>
    </header>

    <main className="flex-1 p-4">
      {error && <div role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
      {!queue ? <p className="py-16 text-center text-muted-foreground">Memuat antrean dapur…</p>
        : !cards?.length ? <div className="flex flex-col items-center justify-center py-24 text-center">
          <p className="text-2xl font-semibold text-muted-foreground">Belum ada pesanan</p>
          <p className="mt-1 text-sm text-muted-foreground">Pesanan baru dari kasir akan muncul otomatis di sini.</p>
        </div>
          : <div className={twoStep ? 'grid gap-6 lg:grid-cols-2' : 'space-y-4'}>
            {columns.map((col) => <section key={col.id} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{col.title}</h2>
                <Badge variant="outline">{col.cards.length}</Badge>
              </div>
              {!col.cards.length ? <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">Kosong</p>
                : <ul className={twoStep ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}>
                  {col.cards.map((card) => {
                    const next = actionOf(card, twoStep)
                    const working = busy.has(card.key)
                    return <li key={card.key} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-lg font-semibold">{where(card)}{card.customerName ? ` · ${card.customerName}` : ''}</span>
                        <Age sentAt={card.sentAt} now={now} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono">{card.billNumber}</span>
                        {card.stationName && <Badge variant="secondary">{card.stationName}</Badge>}
                      </div>
                      <ul className="space-y-2 border-t pt-3">
                        {card.items.map((i) => <li key={i.id}>
                          <div className="text-xl font-semibold leading-snug">
                            {i.qty} × {i.name}
                            {twoStep && i.status === 'IN_PREP' && <span className="ml-2 text-xs font-normal text-muted-foreground">(sedang dibuat)</span>}
                          </div>
                          {i.modifiers.length > 0 && <div className="text-sm text-muted-foreground">{i.modifiers.join(', ')}</div>}
                          {i.note && <div className="text-sm font-medium text-amber-700 dark:text-amber-400">Catatan: {i.note}</div>}
                        </li>)}
                      </ul>
                      <Button className="mt-auto h-12 w-full text-base" disabled={working} onClick={() => void advance(card, next.to, next.items)}>
                        {working ? 'Memproses…' : next.label}
                      </Button>
                    </li>
                  })}
                </ul>}
            </section>)}
          </div>}
    </main>
  </div>
}
