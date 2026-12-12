/** @jsxImportSource react */
// The TV display (/tv): clock with the clock guard, today's prayer times and Hijri date computed here, the
// next-prayer countdown, one bundled slide, and the service worker for offline starts. Content comes from the last
// snapshot the screen received (kept in localStorage; the page's embedded public settings until the first one). An
// unpaired screen shows a pairing code; a revoked one keeps its content and shows a new code in a corner.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'
import type { ScreenState } from '../contract'
import { advanceClock, parseClockState, readClock, syncClock, type ClockState } from './clock'
import { prayerConfig } from '../lib/config'
import { hijriDate, hijriLabel, holidayOn } from '../lib/hijri'
import { addDays, dayTimes, hhmm, hhmmss, isoDate, mosqueDate, mosqueSeconds, nextPrayer, PRAYER_LABELS, PRAYER_ORDER, type MosqueDate } from '../lib/prayer'
import { manualDay } from '../lib/schedule-csv'
import { Qr } from './Qr'
import { fetchScreenState, fetchSnapshot, loadSnapshot, requestCode, saveSnapshot, type Stored } from './sync'
import { TV_CSS } from './style'
import slideUrl from './slide.svg'

const EMBEDDED = getPublicSettings()
const CLOCK_KEY = 'mizwala.clock'
const SYNC_EVERY_MS = 5 * 60_000
const SAVE_EVERY_MS = 60_000
const PAIR_POLL_MS = 3_000
const PING_EVERY_MS = 50_000
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

type Paired = 'unknown' | 'yes' | 'no'
type Pending = Extract<ScreenState, { status: 'pending' }>

function loadClock() {
  try { return parseClockState(localStorage.getItem(CLOCK_KEY)) } catch { return null }
}
function saveClock(state: ClockState | null) {
  try { if (state) localStorage.setItem(CLOCK_KEY, JSON.stringify(state)) } catch { /* storage full or blocked: keep running */ }
}

async function fetchClock(): Promise<ClockState> {
  const sent = Date.now()
  const response = await fetch('/api/tv/time', { cache: 'no-store' })
  const received = Date.now()
  if (!response.ok) throw new Error(`time ${response.status}`)
  const { now } = await response.json() as { now?: unknown }
  if (typeof now !== 'number' || !Number.isFinite(now)) throw new Error('time: bad answer')
  return syncClock(now, sent, received)
}

/** Registers the offline worker and hands it what this page already loaded (it did not control the first load). */
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return
  try {
    await navigator.serviceWorker.register('/tv-sw.js', { scope: '/tv' })
    await navigator.storage?.persist?.()
    const worker = (await navigator.serviceWorker.ready).active
    const assets = performance.getEntriesByType('resource').map(entry => entry.name)
    worker?.postMessage({ type: 'MIZWALA_WARM', assets })
  } catch (error) {
    console.warn('Mizwala: service worker unavailable', error)
  }
}

function dateLabel({ year, month, day }: MosqueDate) {
  return `${DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]} ${year}`
}

const pairUrl = (code: string) => `${location.origin}/admin/mizwala/layar?code=${code}`
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

/** Snapshot sync, pairing, and the socket. `online` is true after any answer from the server. */
function useScreen() {
  const [stored, setStored] = useState<Stored | null>(loadSnapshot)
  const [paired, setPaired] = useState<Paired>('unknown')
  const [pending, setPending] = useState<Pending | null>(null)
  const [online, setOnline] = useState(false)
  const storedRef = useRef(stored)

  const sync = useCallback(async () => {
    try {
      const result = await fetchSnapshot(storedRef.current)
      setOnline(true)
      if (result.kind === 'unpaired') { setPaired('no'); return }
      setPaired('yes')
      setPending(null)
      if (result.kind === 'new' && saveSnapshot(result.stored)) {
        storedRef.current = result.stored
        setStored(result.stored)
        void fetchSnapshot(result.stored).catch(() => {}) // reports the version now shown, so Layar marks it current
      }
    } catch {
      setOnline(false)
    }
  }, [])

  useEffect(() => {
    const offline = () => setOnline(false)
    void sync()
    const interval = setInterval(sync, SYNC_EVERY_MS)
    window.addEventListener('online', sync)
    window.addEventListener('offline', offline)
    return () => { clearInterval(interval); window.removeEventListener('online', sync); window.removeEventListener('offline', offline) }
  }, [sync])

  // Not paired: show a code and wait until an administrator approves it.
  useEffect(() => {
    if (paired !== 'no') return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        let state = await fetchScreenState()
        if (state.status === 'new') state = await requestCode()
        if (stopped) return
        setOnline(true)
        if (state.status === 'paired') { setPending(null); await sync(); return }
        if (state.status === 'pending') setPending(state)
      } catch {
        if (!stopped) setOnline(false)
      }
      if (!stopped) timer = setTimeout(poll, PAIR_POLL_MS)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [paired, sync])

  // Paired: hold a socket that says "changed"; reconnect with backoff. Code 4001: revoked (the sync then sees 401).
  useEffect(() => {
    if (paired !== 'yes') return
    let stopped = false
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout>
    let ping: ReturnType<typeof setInterval>
    let delay = 5_000
    const open = () => {
      clearInterval(ping)
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/tv/live`)
      socket.onopen = () => { delay = 5_000; void sync() }
      socket.onmessage = (event) => { if (event.data === 'changed') void sync() }
      socket.onclose = (event) => {
        clearInterval(ping)
        if (stopped) return
        if (event.code === 4001) { void sync(); return }
        retry = setTimeout(open, delay)
        delay = Math.min(delay * 2, 120_000)
      }
      ping = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, PING_EVERY_MS)
    }
    const reconnect = () => { if (socket?.readyState === WebSocket.CLOSED) { clearTimeout(retry); delay = 5_000; open() } }
    open()
    window.addEventListener('online', reconnect)
    return () => { stopped = true; clearTimeout(retry); clearInterval(ping); socket?.close(1000); window.removeEventListener('online', reconnect) }
  }, [paired, sync])

  return { stored, paired, pending, online }
}

function App() {
  const [clock, setClock] = useState<ClockState | null>(loadClock)
  const [deviceMs, setDeviceMs] = useState(() => Date.now())
  const { stored, paired, pending, online } = useScreen()

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => { setDeviceMs(Date.now()); timer = setTimeout(tick, 1005 - (Date.now() % 1000)) }
    tick()
    void registerWorker()
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    let stopped = false
    const sync = async () => {
      try {
        const next = await fetchClock()
        if (stopped) return
        setClock(next)
        saveClock(next)
      } catch { /* offline: the stored offset stays */ }
    }
    void sync()
    const interval = setInterval(sync, SYNC_EVERY_MS)
    window.addEventListener('online', sync)
    return () => { stopped = true; clearInterval(interval); window.removeEventListener('online', sync) }
  }, [])

  const reading = readClock(clock, deviceMs)

  useEffect(() => {
    const next = advanceClock(clock, reading)
    if (next && clock && next.lastGoodMs - clock.lastGoodMs >= SAVE_EVERY_MS) { setClock(next); saveClock(next) }
  }, [deviceMs]) // eslint-disable-line react-hooks/exhaustive-deps

  const content = stored?.data
  const settings = content?.settings ?? EMBEDDED
  const config = useMemo(() => prayerConfig(settings), [settings])
  const place = config.place
  const today = mosqueDate(reading.nowMs, place.utcOffsetMin)
  const todayIso = isoDate(today)
  const [times, tomorrow] = useMemo(() => {
    const manual = (date: MosqueDate) => manualDay(content?.schedule.find(row => row.date === isoDate(date))) ?? undefined
    const next = addDays(today, 1)
    return [dayTimes(today, place, config.options, manual(today)), dayTimes(next, place, config.options, manual(next))]
  }, [todayIso, config, content]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!reading.trusted) {
    return <div className="tv-warn" role="alert">
      <h1>Jam perangkat belum benar</h1>
      <p>Jam TV lebih awal dari waktu terakhir yang diketahui benar, kemungkinan karena listrik sempat padam. Jadwal sholat disembunyikan supaya tidak salah.</p>
      <p>Sambungkan internet sebentar atau atur jam TV.</p>
    </div>
  }

  if (paired === 'no' && !stored) {
    return <div className="tv-pair">
      <div>
        <h1>Pasangkan layar ini</h1>
        <p>Di HP pengurus, pindai kode QR, atau buka menu <b>Layar</b> di halaman admin lalu ketik kodenya.</p>
        <div className="code">{pending ? spaced(pending.code) : '··· ···'}</div>
        <p>Kode berlaku 10 menit dan diganti otomatis.</p>
      </div>
      {pending && <Qr value={pairUrl(pending.code)} label="Kode QR untuk memasangkan layar" />}
    </div>
  }

  const name = siteTitle(settings)
  const address = typeof settings['mizwala.address'] === 'string' ? settings['mizwala.address'] : ''
  const seconds = mosqueSeconds(reading.nowMs, place.utcOffsetMin)
  const next = nextPrayer(times, tomorrow, seconds)
  const hijri = hijriDate(today, config.hijriCorrection, content?.monthStarts)
  const holiday = holidayOn(hijri)
  const agenda = content?.agenda.filter(item => item.date === todayIso).map(item => item.name) ?? []
  const status = online ? (paired === 'no' ? 'Online · belum dipasangkan' : 'Online') : stored ? 'Offline · konten tersimpan' : 'Offline · belum pernah sinkron'

  return <div className="tv">
    <aside className="tv-side">
      <div className="tv-name">{name}</div>
      {address && <div className="tv-address">{address}</div>}
      <div className="tv-clock">{hhmmss(seconds)}</div>
      <div className="tv-date">{dateLabel(today)} · {config.zoneLabel}<br />{hijriLabel(hijri)}{holiday && <> · {holiday}</>}</div>
      <div className="tv-rows">
        {PRAYER_ORDER.filter(key => (key !== 'imsak' || config.showImsak) && (key !== 'terbit' || config.showTerbit)).map(key => <div key={key} className={key === next.key ? 'tv-row on' : 'tv-row'}>
          <span>{PRAYER_LABELS[key]}</span><span>{hhmm(times[key])}</span>
        </div>)}
      </div>
    </aside>
    <main className="tv-main">
      <div className="tv-stage">
        <img src={slideUrl} alt="" />
        <div className="tv-top">
          <div className="tv-next">Menuju <b>{PRAYER_LABELS[next.key]}</b><span>{hhmmss(next.inSeconds)}</span></div>
          <div className="tv-chip">{status}</div>
        </div>
        <div className="tv-caption"><small>{agenda.length ? 'Agenda hari ini' : 'Selamat datang'}</small><strong>{agenda.length ? agenda.join(' · ') : name}</strong></div>
      </div>
      <div className="tv-ticker">{address || name}</div>
    </main>
    {paired === 'no' && pending && <div className="tv-pair-badge">
      <Qr value={pairUrl(pending.code)} label="Kode QR untuk memasangkan layar" />
      <div><p>Layar ini belum dipasangkan. Kode:</p><div className="code">{spaced(pending.code)}</div></div>
    </div>}
  </div>
}

const style = document.createElement('style')
style.textContent = TV_CSS
document.head.appendChild(style)
createRoot(document.getElementById('spa-root')!).render(<App />)
