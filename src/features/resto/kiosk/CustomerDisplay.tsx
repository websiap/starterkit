/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Maximize2, Minimize2, ReceiptText, Store } from 'lucide-react'
import { brandOf } from '@/features/brand/brand'
import type { PublicSettings } from '@/features/settings/contract'
import { Button } from '@/ui/components/button'
import { PING, type KioskCustomerView } from '../contract'
import { SERVICE_TYPE_LABELS } from '../app/cashier/labels'
import { rupiah } from '../app/format'
import { useWakeLock } from './useWakeLock'
import ChargeLines from '../app/cashier/ChargeLines'

const TICKER_CSS = `@keyframes resto-marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
@keyframes resto-fade { from { opacity: 0.25; } to { opacity: 1; } }
.resto-marquee { display: flex; width: max-content; animation: resto-marquee 26s linear infinite; }
.resto-fade { animation: resto-fade 450ms ease-out; }`

export default function CustomerDisplay({ outletName, onRevoked }: {
  outletName: string
  onRevoked: () => void
}) {
  const [view, setView] = useState<KioskCustomerView | null>(null)
  const [live, setLive] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [slideIdx, setSlideIdx] = useState(0)
  const [logo, setLogo] = useState<{ light: string; dark: string } | null>(null)
  const [thanksDismissedFor, setThanksDismissedFor] = useState<number | null>(null)
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useWakeLock()

  useEffect(() => {
    void fetch('/api/settings')
      .then((res) => res.ok ? res.json() as Promise<PublicSettings> : null)
      .then((s) => { if (s) setLogo(brandOf(s).logo) })
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/kiosk/customer/view', { cache: 'no-store' })
      if (res.status === 401) { onRevoked(); return }
      if (!res.ok) return
      const body = await res.json() as KioskCustomerView
      setView(body)
    } catch { /* retry on next poll */ }
  }, [onRevoked])

  useEffect(() => { void load() }, [load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { const t = setInterval(() => { if (!live) void load() }, 10_000); return () => clearInterval(t) }, [live, load])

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
        if (typeof event.data === 'string' && event.data !== 'pong') void load()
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

  const slides = view?.config.slides ?? []
  const slideSeconds = view?.config.slideSeconds ?? 8
  useEffect(() => {
    if (slides.length <= 1) return
    const t = setInterval(() => setSlideIdx((i) => (i + 1) % slides.length), slideSeconds * 1000)
    return () => clearInterval(t)
  }, [slides.length, slideSeconds])

  const paidBillId = view?.bill?.status === 'PAID' ? view.bill.id : null
  const thankYouSeconds = view?.config.thankYouSeconds ?? 6
  useEffect(() => {
    if (thanksTimer.current) { clearTimeout(thanksTimer.current); thanksTimer.current = null }
    if (paidBillId === null || thanksDismissedFor === paidBillId) return
    thanksTimer.current = setTimeout(() => setThanksDismissedFor(paidBillId), thankYouSeconds * 1000)
    return () => { if (thanksTimer.current) clearTimeout(thanksTimer.current) }
  }, [paidBillId, thankYouSeconds, thanksDismissedFor])

  const cfg = view?.config
  const dark = cfg?.theme === 'dark'
  const logoSrc = logo ? (dark ? logo.dark : logo.light) : null
  const bill = view?.bill ?? null
  const showThanks = bill?.status === 'PAID' && thanksDismissedFor !== bill.id
  const showOrder = Boolean(cfg?.enabled && bill?.status === 'OPEN')
  const activeSlide = slides.length ? slides[slideIdx % slides.length] : null

  const dateText = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(now))
  const timeText = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(now))

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.()
  }

  const rootCls = dark ? 'bg-zinc-950 text-zinc-50' : 'bg-white text-zinc-900'
  const barCls = dark ? 'border-zinc-800 bg-zinc-900/90' : 'border-zinc-200 bg-white'
  const panelCls = dark ? 'bg-zinc-900/70 border-zinc-800' : 'bg-zinc-100/70 border-zinc-200'
  const cardCls = dark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'
  const mutedCls = dark ? 'text-zinc-400' : 'text-zinc-500'

  const PromoPane = <div className={`relative flex flex-1 flex-col justify-between overflow-hidden p-6 ${panelCls}`}>
    <div className="flex flex-1 items-center justify-center overflow-hidden">
      {activeSlide ? (
        <img
          key={activeSlide.id}
          src={`/api/kiosk/customer/slides/${activeSlide.id}`}
          alt="Promo"
          className="resto-fade max-h-full w-full rounded-xl object-contain shadow-sm"
        />
      ) : (
        <div className="max-w-lg space-y-3 text-center">
          {logoSrc
            ? <img src={logoSrc} alt={view?.outletName ?? outletName} className="mx-auto h-16 max-w-48 object-contain" />
            : <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
              <Store className="size-8" />
            </div>}
          <h2 className="text-3xl font-bold tracking-tight">{view?.outletName ?? outletName}</h2>
          <p className={`text-lg ${mutedCls}`}>{cfg?.welcomeText || 'Selamat datang!'}</p>
        </div>
      )}
    </div>
    {activeSlide && cfg?.welcomeText && (
      <div className={`mt-4 rounded-xl border p-4 shadow-xs ${cardCls}`}>
        <span className="inline-block rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">Info outlet</span>
        <p className="mt-1.5 text-sm font-medium">{cfg.welcomeText}</p>
      </div>
    )}
  </div>

  return <div className={`flex h-screen w-screen flex-col overflow-hidden ${rootCls}`}>
    <style>{TICKER_CSS}</style>

    <header className={`flex shrink-0 items-center justify-between gap-4 border-b px-5 py-3 ${barCls}`}>
      <div className="flex items-center gap-3">
        {logoSrc
          ? <img src={logoSrc} alt={view?.outletName ?? outletName} className="h-9 max-w-28 object-contain" />
          : <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Store className="size-5" />
          </div>}
        <div className="flex items-center gap-2.5">
          <span className="text-base font-semibold">{view?.outletName ?? outletName}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${live ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`}>
            <span className={`size-1.5 rounded-full ${live ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {live ? 'Kasir Siap' : 'Menghubungkan…'}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span className={`hidden text-sm sm:inline ${mutedCls}`}>{dateText}</span>
        <span className={`rounded-md border px-2.5 py-1 font-mono text-sm font-semibold tabular-nums ${cardCls}`}>{timeText}</span>
        <Button variant="ghost" size="icon" onClick={toggleFullscreen} aria-label={fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}>
          {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
      </div>
    </header>

    <main className="flex min-h-0 flex-1">
      {showThanks && bill ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className={`w-full max-w-lg space-y-4 rounded-2xl border p-8 text-center shadow-sm ${cardCls}`}>
            <CheckCircle2 className="mx-auto size-16 text-emerald-500" />
            <h1 className="text-3xl font-bold">Terima kasih!</h1>
            <p className={`text-base ${mutedCls}`}>{cfg?.welcomeText || 'Pembayaran berhasil diterima.'}</p>
            <div className={`space-y-2 rounded-xl border p-4 text-sm ${panelCls}`}>
              <div className="flex justify-between">
                <span className={mutedCls}>Total dibayar</span>
                <span className="font-mono text-lg font-bold tabular-nums">{rupiah(bill.total)}</span>
              </div>
              {bill.cashChange !== null && bill.cashChange > 0 && (
                <div className="flex justify-between">
                  <span className={mutedCls}>Kembalian</span>
                  <span className="font-mono text-lg font-bold text-emerald-600 tabular-nums dark:text-emerald-400">{rupiah(bill.cashChange)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : showOrder && bill ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          <div className="hidden min-h-0 lg:flex">{PromoPane}</div>
          <div className={`flex min-h-0 flex-col border-l ${dark ? 'border-zinc-800 bg-zinc-950' : 'border-zinc-200 bg-white'}`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-6 py-4 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
              <div className="flex items-center gap-2 font-semibold">
                <ReceiptText className="size-4 text-primary" />
                <span>Daftar Pesanan</span>
                <span className={`text-xs font-normal ${mutedCls}`}>
                  · {bill.serviceType === 'TAKEAWAY' ? SERVICE_TYPE_LABELS.TAKEAWAY : bill.tableLabel ? `Meja ${bill.tableLabel}` : SERVICE_TYPE_LABELS.DINE_IN}
                </span>
              </div>
              <span className="rounded-full bg-primary/15 px-3 py-0.5 text-xs font-semibold text-primary">
                {bill.items.reduce((sum, i) => sum + i.qty, 0)} item
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              {cfg?.showItems ? (
                <ul className="divide-y divide-border/60">
                  {bill.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-4 py-3.5">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-md bg-primary/15 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                          {item.qty}×
                        </span>
                        <div className="min-w-0">
                          <p className="text-base font-semibold leading-snug">{item.name}</p>
                          <p className={`text-xs ${mutedCls}`}>@ {rupiah(item.unitPrice)}</p>
                          {item.modifiers.length > 0 && <p className={`mt-0.5 text-xs ${mutedCls}`}>{item.modifiers.join(', ')}</p>}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-base font-semibold tabular-nums">{rupiah(item.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className={`text-sm ${mutedCls}`}>Silakan periksa total pembayaran di bawah ini.</p>
                </div>
              )}
            </div>

            <div className={`border-t px-6 py-5 ${dark ? 'border-zinc-800 bg-zinc-900/60' : 'border-zinc-200 bg-zinc-50/80'}`}>
              <ChargeLines charges={bill.charges} muted={mutedCls} className="mb-3" />
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className={`text-xs font-medium uppercase tracking-wider ${mutedCls}`}>Total Pembayaran</p>
                  <p className={`mt-0.5 font-mono text-xs ${mutedCls}`}>{bill.number}</p>
                </div>
                <p className="font-mono text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">{rupiah(bill.total)}</p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">{PromoPane}</div>
      )}
    </main>

    {cfg?.tickerText && (
      <footer className={`shrink-0 overflow-hidden border-t py-2 text-sm font-medium ${dark ? 'border-zinc-800 bg-zinc-900 text-zinc-200' : 'border-zinc-200 bg-zinc-50 text-zinc-700'}`}>
        <div className="resto-marquee">
          <span className="px-8">{cfg.tickerText}</span>
          <span className="px-8" aria-hidden="true">{cfg.tickerText}</span>
        </div>
      </footer>
    )}
  </div>
}
