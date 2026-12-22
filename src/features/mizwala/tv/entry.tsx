/** @jsxImportSource react */
// The TV display (/tv): clock with the clock guard, today's prayer times and Hijri date computed here, the
// next-prayer countdown, worship phases, running text, one bundled slide, and the service worker for offline starts.
// Layout, palette, and text scale come from the `tampilan` settings. Content comes from the last
// snapshot the screen received (kept in localStorage; the page's embedded public settings until the first one). An
// unpaired screen shows a pairing code; a revoked one keeps its content and shows a new code in a corner.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'
import type { ScreenState, Snapshot } from '../contract'
import { advanceClock, parseClockState, readClock, syncClock, type ClockState } from './clock'
import { brandOf } from '@/features/brand/brand'
import { displayConfig, prayerConfig, type DisplayConfig } from '../lib/config'
import { hijriDate, hijriLabel, holidayOn } from '../lib/hijri'
import { addDays, dayTimes, hhmm, hhmmss, isoDate, mosqueDate, mosqueSeconds, nextPrayer, PRAYER_LABELS, PRAYER_ORDER, type MosqueDate, type Obligatory, type PrayerKey } from '../lib/prayer'
import { manualDay } from '../lib/schedule-csv'
import { phaseAt, type PhaseId, type PhaseState } from '../lib/phases'
import { fillTicker, type TickerItem } from '../lib/ticker'
import { EMPTY_INFO, fridaySlideDue, longDate, OFFICER_PRAYERS, officersOn, PRAYER_NAMES, quoteAt, rupiah, slideHasContent, tickerValues, upcomingFriday, upcomingKajian, type OfficerPrayer, type ScreenInfo } from '../lib/info'
import { activeSlides, youtubeId, type ScreenSlide } from '../lib/slides'
import { nightFor, openSeats, QURBAN_KINDS, qurbanPage, tarawihTonight } from '../lib/seasonal'
import { driftPosition, sleeping } from '../lib/sleep'
import { adzanFile, adzanSeconds, audioAt, EMPTY_AUDIO, SILENT_PHASES, type AudioCue } from '../lib/audio'
import { useAudioPlayer } from './audio-player'
import { Qr } from './Qr'
import { cacheMedia, mediaUrl, pruneMedia } from './media-cache'
import { newerEntry, reloadFor } from './update'
import { fetchScreenState, fetchSnapshot, loadSnapshot, requestCode, saveSnapshot, type Stored } from './sync'
import { TV_CSS } from './style'
import slideUrl from './slide.svg'

const EMBEDDED = getPublicSettings()
// `/tv?preview`: the admin's Tampilan and Fase ibadah pages show this page in a frame and send it unsaved settings.
// It neither syncs, pairs, nor registers the worker.
const PREVIEW = new URLSearchParams(location.search).has('preview')
const CLOCK_KEY = 'mizwala.clock'
const SYNC_EVERY_MS = 5 * 60_000
const SAVE_EVERY_MS = 60_000
const PAIR_POLL_MS = 3_000
const PING_EVERY_MS = 50_000
const TEST_SECONDS = 30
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
  const [test, setTest] = useState<{ phase: PhaseId; startedMs: number } | null>(null)
  const [update, setUpdate] = useState<string | null>(null) // a newer build's entry, reloaded to when the screen is idle
  const [audioStop, setAudioStop] = useState(0) // changes on each "Hentikan audio" from the admin
  const storedRef = useRef(stored)

  const sync = useCallback(async () => {
    try {
      const result = await fetchSnapshot(storedRef.current)
      setOnline(true)
      if (result.kind === 'unpaired') { setPaired('no'); return }
      setPaired('yes')
      setPending(null)
      if (result.kind === 'new') {
        try { await cacheMedia(result.stored.data.media ?? []) } catch (error) {
          console.warn('Mizwala: media not downloaded, keeping the current content', error) // retried at the next sync
          return
        }
        if (!saveSnapshot(result.stored)) return
        storedRef.current = result.stored
        setStored(result.stored)
        void pruneMedia(result.stored.data.media ?? []).catch(() => {})
        void fetchSnapshot(result.stored).catch(() => {}) // reports the version now shown, so Layar marks it current
      }
    } catch {
      setOnline(false)
    }
  }, [])

  useEffect(() => {
    if (PREVIEW) return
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
      socket.onopen = () => { delay = 5_000; void sync(); void newerEntry().then(entry => { if (entry) setUpdate(entry) }) } // a deploy closes sockets, so the reconnect checks the build
      socket.onmessage = (event) => {
        if (event.data === 'changed') { void sync(); return }
        try {
          const message = JSON.parse(String(event.data)) as { type?: string; phase?: PhaseId | null }
          if (message.type === 'test') setTest(message.phase ? { phase: message.phase, startedMs: Date.now() } : null)
          if (message.type === 'audio-stop') setAudioStop(Date.now())
        } catch { /* not ours */ }
      }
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

  // A test ends by itself after TEST_SECONDS.
  useEffect(() => {
    if (!test) return
    const timer = setTimeout(() => setTest(null), TEST_SECONDS * 1000 - (Date.now() - test.startedMs))
    return () => clearTimeout(timer)
  }, [test])

  // Also check every 30 minutes, for a deploy the socket did not notice.
  useEffect(() => {
    if (PREVIEW) return
    const timer = setInterval(() => void newerEntry().then(entry => { if (entry) setUpdate(entry) }), 30 * 60_000)
    return () => clearInterval(timer)
  }, [])

  return { stored, paired, pending, online, test, update, audioStop }
}

type PreviewMessage = { type: 'mizwala-preview'; settings: Record<string, unknown>; ticker: TickerItem[]; slides?: ScreenSlide[]; info?: ScreenInfo; phase: PhaseId | null }

/** In preview mode: the content the admin page sends (same origin only), and when its phase was chosen. */
function usePreview() {
  const [preview, setPreview] = useState<{ content: Snapshot; phase: PhaseId | null; startedMs: number } | null>(null)
  useEffect(() => {
    if (!PREVIEW) return
    const receive = (event: MessageEvent) => {
      const data = event.data as Partial<PreviewMessage> | null
      if (event.origin !== location.origin || data?.type !== 'mizwala-preview' || !data.settings) return
      setPreview(previous => ({
        content: { settings: data.settings!, monthStarts: [], agenda: [], schedule: [], ticker: data.ticker ?? [], slides: data.slides ?? [], media: [], info: data.info ?? EMPTY_INFO, audio: EMPTY_AUDIO },
        phase: data.phase ?? null,
        startedMs: previous && previous.phase === (data.phase ?? null) ? previous.startedMs : Date.now(),
      }))
    }
    window.addEventListener('message', receive)
    window.parent.postMessage({ type: 'mizwala-preview-ready' }, location.origin)
    return () => window.removeEventListener('message', receive)
  }, [])
  return preview
}

/** Three short beeps through Web Audio (no file to cache). Silent when the kiosk browser blocks audio. */
function beep() {
  try {
    const context = new AudioContext()
    for (let i = 0; i < 3; i++) {
      const tone = context.createOscillator(), gain = context.createGain()
      tone.frequency.value = 880
      gain.gain.setValueAtTime(0.25, context.currentTime + i * 0.35)
      gain.gain.setValueAtTime(0, context.currentTime + i * 0.35 + 0.2)
      tone.connect(gain).connect(context.destination)
      tone.start(context.currentTime + i * 0.35)
      tone.stop(context.currentTime + i * 0.35 + 0.2)
    }
    setTimeout(() => void context.close(), 1500)
  } catch { /* no audio */ }
}

const countdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** The full-screen phase views. Normal and syuruq return null (syuruq is a banner on the normal screen). */
function PhaseScreen({ phase, label, imam, clock, display }: { phase: PhaseState; label: string; imam?: string; clock: string; display: DisplayConfig }) {
  switch (phase.id) {
    case 'menjelang': return <div className="tv-phase"><small>Menjelang adzan</small><h1>{label}</h1><div className="count">{countdown(phase.endsIn)}</div><div className="clock">{clock}</div></div>
    case 'adzan': return <div className="tv-phase"><small>Waktunya adzan</small><h1>{label}</h1><p>Mari hentikan aktivitas dan jawab panggilan adzan.</p><div className="clock">{clock}</div></div>
    case 'iqomah': return <div className="tv-phase"><small>Menjelang iqomah</small><h1>{label}</h1><div className="count">{countdown(phase.endsIn)}</div>{imam && <div className="imam">Imam: {imam}</div>}{display.iqomahMessage && <p>{display.iqomahMessage}</p>}</div>
    case 'tarawih': return <div className="tv-phase dark"><h1>Sholat tarawih</h1><div className="clock">{clock}</div></div>
    case 'khutbah': return <div className="tv-phase dark"><h1>Khutbah Jumat sedang berlangsung</h1><p>Mohon tidak berbicara dan matikan nada dering.</p><div className="clock">{clock}</div></div>
    case 'sholat':
      if (display.sholatScreen === 'black') return <div className="tv-phase dark" />
      if (display.sholatScreen === 'calm') return <div className="tv-phase dark"><h1>Sholat {label}</h1><div className="clock">{clock}</div></div>
      return <div className="tv-phase dark"><div className="clock">{clock}</div></div>
    default: return null
  }
}

type InfoContext = { info: ScreenInfo; date: string; weekday: number; qurbanContact: string }
const AUTO_FRIDAY: ScreenSlide = { id: -1, type: 'friday', mediaId: null, ref: null, title: '', body: '', url: '', durationS: 15, exclusive: false, fullscreen: false, schedule: { from: null, until: null, days: [], start: null, end: null } }
const shortDate = (iso: string) => longDate(iso, false).replace(/ \d{4}$/, '')
const Li = ({ k, v, className }: { k: React.ReactNode; v: React.ReactNode; className?: string }) => <div className={`tv-li ${className ?? ''}`}><span>{k}</span><b>{v}</b></div>

/** Officers, the cash book, kajian, and quotes, drawn from the snapshot's `info`. */
function InfoSlide({ slide, ctx }: { slide: ScreenSlide; ctx: InfoContext }) {
  const { info, date, weekday } = ctx
  switch (slide.type) {
    case 'quote': {
      const quote = quoteAt(info.quotes, Math.floor(Date.now() / ((slide.durationS ?? 10) * 1000)))
      return <div className="tv-info tv-quote">{quote && <><p>“{quote.text}”</p>{quote.source && <small>{quote.source}</small>}</>}</div>
    }
    case 'finance': {
      const book = info.books.find(b => b.id === slide.ref)
      if (!book) return null
      return <div className="tv-info"><h2>{book.name}</h2>
        <div className="tv-list">
          <Li k="Saldo awal" v={rupiah(book.opening)} /><Li k="Pemasukan" v={rupiah(book.income)} /><Li k="Pengeluaran" v={rupiah(book.expense)} />
          <Li className="total" k="Saldo" v={rupiah(book.balance)} />
        </div>
        {book.lines.length > 0 && <div className="tv-list">{book.lines.slice(0, 4).map(line =>
          <Li key={line.id} k={`${shortDate(line.date)} · ${line.note}`} v={<span className={line.kind === 'in' ? 'in' : ''}>{line.kind === 'in' ? '+' : '−'}{rupiah(line.amount).slice(3)}</span>} />)}</div>}
      </div>
    }
    case 'kajian': {
      const list = upcomingKajian(info.kajian, date)
      const first = list[0]
      if (list.length === 1 && first.mediaId) return <div className="tv-info"><div className="tv-poster"><img src={mediaUrl(first.mediaId)} alt="" />
        <div><div className="sub">Kajian · {longDate(first.date)}{first.time && `, ${first.time}`}</div><h2>{first.title}</h2>{first.speaker && <div className="sub">{first.speaker}{first.place && ` · ${first.place}`}</div>}</div></div></div>
      return <div className="tv-info"><h2>Jadwal kajian</h2><div className="tv-list">{list.map(k =>
        <Li key={k.id} k={<>{k.title}{k.speaker && <> · {k.speaker}</>}</>} v={`${k.date === date ? 'Hari ini' : shortDate(k.date)}${k.time ? `, ${k.time}` : ''}`} />)}</div></div>
    }
    case 'officers': {
      const jumat = weekday === 5 ? upcomingFriday(info.friday, date) : null
      const rows = officersOn(info.officers, weekday).filter(o => !(jumat?.date === date && o.prayer === 'dzuhur'))
      return <div className="tv-info"><h2>Petugas sholat hari ini</h2><div className="tv-list">
        {jumat?.date === date && <Li k="Jumat" v={[jumat.imam && `Imam ${jumat.imam}`, jumat.muadzin && `Muadzin ${jumat.muadzin}`].filter(Boolean).join(' · ')} />}
        {rows.map(o => <Li key={o.prayer} k={PRAYER_NAMES[o.prayer]} v={[o.imam && `Imam ${o.imam}`, o.muadzin && `Muadzin ${o.muadzin}`].filter(Boolean).join(' · ')} />)}
      </div></div>
    }
    case 'friday': {
      const row = upcomingFriday(info.friday, date)
      if (!row) return null
      return <div className="tv-info"><div className="sub">{row.date === date ? 'Hari ini' : longDate(row.date)}</div><h2>Petugas sholat Jumat</h2><div className="tv-list">
        {row.khatib && <Li k="Khatib" v={row.khatib} />}{row.imam && <Li k="Imam" v={row.imam} />}{row.muadzin && <Li k="Muadzin" v={row.muadzin} />}
      </div></div>
    }
    case 'ramadhan': {
      const night = nightFor(info.nights, date)
      const book = info.books.find(b => b.id === slide.ref)
      const names = night ? [['Imam', night.imam], ['Bilal', night.bilal], ['Kultum', night.kultum], ['Takjil', night.takjil]].filter(([, v]) => v) : []
      return <div className="tv-info">
        {night && <><div className="sub">{night.date === date ? 'Malam ini' : longDate(night.date)} · malam ke-{night.night}</div><h2>Tarawih Ramadhan</h2>
          {names.length > 0 && <div className="tv-list">{names.map(([k, v]) => <Li key={k} k={k} v={v} />)}</div>}</>}
        {book && <div className="tv-list"><Li k={book.name} v="" /><Li k="Terkumpul" v={rupiah(book.income)} /><Li className="total" k="Saldo" v={rupiah(book.balance)} /></div>}
      </div>
    }
    case 'qurban': {
      const animals = qurbanPage(info.qurban, Math.floor(Date.now() / ((slide.durationS ?? 10) * 1000)))
      const open = info.qurban.reduce((sum, animal) => sum + openSeats(animal), 0)
      return <div className="tv-info"><h2>Peserta qurban</h2><div className="tv-list">{animals.map(animal => {
        const named = animal.shares.filter(share => share.name)
        const free = openSeats(animal)
        return <Li key={animal.id} k={<>{animal.label}<small>{QURBAN_KINDS[animal.kind].short}</small></>} v={<>
          {named.map(share => `${share.name}${share.paid ? ' ✓' : ''}`).join(', ')}{free > 0 && <span className="in">{named.length ? ' · ' : ''}{animal.shares.length > 1 ? `${free} slot tersedia` : 'tersedia'}</span>}</>} />
      })}</div>
        {open > 0 && <div className="sub">Masih tersedia {open} slot{ctx.qurbanContact && <> · hubungi {ctx.qurbanContact}</>}</div>}
      </div>
    }
    default: return null
  }
}

/** Plays the due slides in turn: images and text for their duration, a video to its end (or its duration). */
function Stage({ slides, fallback, onCurrent, ctx }: { slides: ScreenSlide[]; fallback: React.ReactNode; onCurrent: (slide: ScreenSlide | null) => void; ctx: InfoContext }) {
  const [index, setIndex] = useState(0)
  const key = slides.map(slide => slide.id).join(',')
  const current = slides.length ? slides[index % slides.length] : null
  const next = useCallback(() => setIndex(i => (i + 1) % Math.max(1, slides.length)), [slides.length])
  useEffect(() => { setIndex(0) }, [key])
  useEffect(() => { onCurrent(current) }, [current, onCurrent])
  useEffect(() => {
    if (!current || (current.type === 'video' && current.durationS === null) || slides.length < 2 && current.type !== 'video') return
    const timer = setTimeout(next, (current.durationS ?? 10) * 1000)
    return () => clearTimeout(timer)
  }, [current, next, slides.length])
  if (!current) return <>{fallback}</>
  const media = current.mediaId ? mediaUrl(current.mediaId) : ''
  switch (current.type) {
    case 'image': return <img key={current.id} className="tv-slide" src={media} alt="" />
    case 'video': return <video key={current.id} className="tv-slide" src={media} autoPlay muted playsInline loop={slides.length === 1} onEnded={next} onError={next} />
    case 'text': return <div key={current.id} className="tv-text">{current.title && <h2>{current.title}</h2>}{current.body && <p>{current.body}</p>}</div>
    case 'youtube': {
      const id = youtubeId(current.url)
      return <iframe key={current.id} className="tv-slide" title="YouTube" allow="autoplay" src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}`} />
    }
    case 'web': return <iframe key={current.id} className="tv-slide" title="Halaman web" src={current.url} sandbox="allow-scripts allow-same-origin" />
    default: return <InfoSlide key={current.id} slide={current} ctx={ctx} />
  }
}

function Ticker({ items, fallback, secondsPer100 }: { items: TickerItem[]; fallback: string; secondsPer100: number }) {
  if (!items.length) return <div className="tv-ticker"><span>{fallback}</span></div>
  const length = items.reduce((sum, item) => sum + item.label.length + item.text.length + 6, 0)
  return <div className="tv-ticker"><span className="run" style={{ ['--dur' as string]: `${Math.max(12, Math.round(length * secondsPer100 / 100) + 8)}s` }}>
    {items.map((item, index) => <span key={index}>{index > 0 && <i>•</i>}{item.label && <b>{item.label}</b>}{item.text}</span>)}
  </span></div>
}

function App() {
  const [clock, setClock] = useState<ClockState | null>(() => PREVIEW ? null : loadClock())
  const [deviceMs, setDeviceMs] = useState(() => Date.now())
  const screen = useScreen()
  const preview = usePreview()
  const { stored, pending } = screen
  const paired: Paired = PREVIEW ? 'yes' : screen.paired
  const online = PREVIEW || screen.online
  const test = PREVIEW ? (preview?.phase ? { phase: preview.phase, startedMs: preview.startedMs } : null) : screen.test
  const lastPhase = useRef<PhaseId>('normal')

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => { setDeviceMs(Date.now()); timer = setTimeout(tick, 1005 - (Date.now() % 1000)) }
    tick()
    if (!PREVIEW) void registerWorker()
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (PREVIEW) return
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

  const content = PREVIEW ? preview?.content : stored?.data
  const settings = content?.settings ?? EMBEDDED
  const config = useMemo(() => prayerConfig(settings), [settings])
  const display = useMemo(() => displayConfig(settings), [settings])
  const minuteKey = Math.floor(reading.nowMs / 60_000)
  const place = config.place
  const today = mosqueDate(reading.nowMs, place.utcOffsetMin)
  const todayIso = isoDate(today)
  const [times, tomorrow] = useMemo(() => {
    const manual = (date: MosqueDate) => manualDay(content?.schedule.find(row => row.date === isoDate(date))) ?? undefined
    const next = addDays(today, 1)
    return [dayTimes(today, place, config.options, manual(today)), dayTimes(next, place, config.options, manual(next))]
  }, [todayIso, config, content]) // eslint-disable-line react-hooks/exhaustive-deps

  const seconds = mosqueSeconds(reading.nowMs, place.utcOffsetMin)
  const friday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay() === 5
  const next = nextPrayer(times, tomorrow, seconds)
  const nextObligatory = next.key as Obligatory
  const audio = content?.audio ?? EMPTY_AUDIO
  const info = useMemo(() => ({ ...EMPTY_INFO, ...content?.info }), [content])
  // Tarawih: tonight is listed in the Ramadhan table, or tomorrow is in Ramadhan by the Hijri calendar.
  const tarawih = tarawihTonight(info.nights, todayIso, hijriDate(addDays(today, 1), config.hijriCorrection, content?.monthStarts).month)
  const durations = useMemo(() => Object.fromEntries((content?.media ?? []).flatMap(item => item.durationS ? [[item.id, item.durationS]] : [])) as Record<string, number>, [content])
  const phases = useMemo(() => ({ ...display.phases, adzanSec: adzanSeconds(audio.adzan, durations) }), [display, audio, durations])
  const phase: PhaseState = test
    ? { id: test.phase, prayer: nextObligatory, endsIn: PREVIEW ? 300 - (Math.floor((deviceMs - test.startedMs) / 1000) % 300) : Math.max(0, TEST_SECONDS - Math.floor((deviceMs - test.startedMs) / 1000)) }
    : phaseAt(times, seconds, friday, phases, tarawih)
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()
  const minute = Math.floor(seconds / 60)
  const asleep = !PREVIEW && !test && sleeping(display.sleep, minute, times, phase.id)
  // The officers shown by {imam} and {muadzin}, and the imam on the iqomah screen: of the prayer under way, else of the coming one today.
  const inPrayer = phase.id !== 'normal' && phase.id !== 'syuruq' && OFFICER_PRAYERS.includes(phase.prayer as OfficerPrayer)
  const officerPrayer = inPrayer ? phase.prayer as OfficerPrayer : OFFICER_PRAYERS.find(key => times[key] * 60 > seconds) ?? null
  const values = useMemo(() => tickerValues(info, { date: todayIso, weekday, next: officerPrayer, dayNumber: Math.floor(Date.UTC(today.year, today.month - 1, today.day) / 86_400_000) }),
    [info, todayIso, officerPrayer]) // eslint-disable-line react-hooks/exhaustive-deps
  const tickerItems = useMemo(() => fillTicker(content?.ticker ?? [], values), [content, values])
  const slides = useMemo(() => {
    const due = activeSlides(content?.slides ?? [], { date: todayIso, weekday, minute, online }).filter(slide => slideHasContent(slide, info, todayIso, weekday))
    const autoFriday = display.fridaySlide && fridaySlideDue(weekday, minute, times.maghrib, times.dzuhur) && upcomingFriday(info.friday, todayIso) && !due.some(slide => slide.exclusive || slide.type === 'friday')
    return autoFriday ? [AUTO_FRIDAY, ...due] : due
  }, [content, todayIso, minuteKey, online, display.fridaySlide, times]) // eslint-disable-line react-hooks/exhaustive-deps
  const [shownSlide, setShownSlide] = useState<ScreenSlide | null>(null)
  const label = (key: PrayerKey | null) => !key ? '' : key === 'dzuhur' && friday ? 'Jumat' : PRAYER_LABELS[key]

  // Audio: the adzan file in the Adzan phase (also in "Uji di TV"), else the playlist due, except while the congregation
  // is quiet. Keys carry the date, so a playlist stopped or skipped today still plays tomorrow.
  let cue: AudioCue | null = null
  if (!PREVIEW && reading.trusted && phase.id === 'adzan' && phase.prayer) {
    const file = adzanFile(audio.adzan, phase.prayer)
    const length = test ? TEST_SECONDS : phases.adzanSec[phase.prayer] ?? phases.adzanMin * 60
    const into = Math.max(0, length - phase.endsIn)
    const key = test ? `test-${test.startedMs}` : `${todayIso}/adzan-${phase.prayer}`
    if (file) cue = { windowKey: key, itemKey: `${key}#0`, mediaId: file, offset: into, late: into, catchUp: false }
  } else if (!PREVIEW && reading.trusted && !test && !SILENT_PHASES.includes(phase.id)) {
    const due = audioAt(audio, { times, seconds, weekday, friday, phases, durations })
    if (due) cue = { ...due, windowKey: `${todayIso}/${due.windowKey}`, itemKey: `${todayIso}/${due.itemKey}` }
  }
  const sound = useAudioPlayer(cue, screen.audioStop)

  useEffect(() => {
    const previous = lastPhase.current
    lastPhase.current = phase.id
    if (display.beep && !PREVIEW && reading.trusted && !sound.playing && ((phase.id === 'menjelang' && previous !== 'menjelang') || (phase.id === 'sholat' && previous === 'iqomah'))) beep()
  }, [phase.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // A newer build is waiting: reload while nothing time-critical shows (online, normal phase, no test).
  const idle = !PREVIEW && screen.online && phase.id === 'normal' && !test
  useEffect(() => { if (screen.update && idle) reloadFor(screen.update) }, [screen.update, idle])

  const rootClass = `tv-root p-${display.palette}`
  const rootStyle = { ['--u' as string]: `${display.textScale / 100}vmax` }

  if (!reading.trusted) {
    return <div className="tv-warn" role="alert">
      <h1>Jam perangkat belum benar</h1>
      <p>Jam TV lebih awal dari waktu terakhir yang diketahui benar, kemungkinan karena listrik sempat padam. Jadwal sholat disembunyikan supaya tidak salah.</p>
      <p>Sambungkan internet sebentar atau atur jam TV.</p>
    </div>
  }

  if (paired === 'no' && !stored) {
    return <div className={rootClass} style={rootStyle}><div className="tv-pair">
      <div>
        <h1>Pasangkan layar ini</h1>
        <p>Di HP pengurus, pindai kode QR, atau buka menu <b>Layar</b> di halaman admin lalu ketik kodenya.</p>
        <div className="code">{pending ? spaced(pending.code) : '··· ···'}</div>
        <p>Kode berlaku 10 menit dan diganti otomatis.</p>
      </div>
      {pending && <Qr value={pairUrl(pending.code)} label="Kode QR untuk memasangkan layar" />}
    </div></div>
  }

  if (asleep) {
    const at = driftPosition(minuteKey)
    return <div className={rootClass} style={rootStyle}><div className="tv-sleep"><div className="clock" style={{ left: `${at.left}%`, top: `${at.top}%` }}>{hhmm(Math.floor(seconds / 60))}</div></div></div>
  }

  const name = siteTitle(settings)
  const address = typeof settings['mizwala.address'] === 'string' ? settings['mizwala.address'] : ''
  const brand = brandOf(settings)
  const logo = display.showLogo && brand.logo ? (display.palette === 'pasir' ? brand.logo.light : brand.logo.dark) : null
  const hijri = hijriDate(today, config.hijriCorrection, content?.monthStarts)
  const holiday = holidayOn(hijri)
  const agenda = content?.agenda.filter(item => item.date === todayIso).map(item => item.name) ?? []
  const status = PREVIEW ? 'Pratinjau' : online ? (paired === 'no' ? 'Online · belum dipasangkan' : 'Online') : stored ? 'Offline · konten tersimpan' : 'Offline · belum pernah sinkron'
  const clockText = hhmmss(seconds)

  return <div className={rootClass} style={rootStyle}>
    <div className={`tv l-${display.layout}${shownSlide?.fullscreen ? ' tv-full' : ''}`}>
      <header className="tv-head">
        {logo && <img src={logo} alt="" />}
        <div><div className="tv-name">{name}</div>{address && <div className="tv-address">{address}</div>}</div>
      </header>
      <div className="tv-time">
        <div className="tv-clock">{display.layout === 'bottom' ? clockText.slice(0, 5) : clockText}</div>
        <div className="tv-date">{dateLabel(today)} · {config.zoneLabel}<br />{hijriLabel(hijri)}{holiday && <> · {holiday}</>}</div>
      </div>
      <div className="tv-rows">
        {PRAYER_ORDER.filter(key => (key !== 'imsak' || config.showImsak) && (key !== 'terbit' || config.showTerbit)).map(key => <div key={key} className={key === next.key ? 'tv-row on' : 'tv-row'}>
          <span>{label(key)}</span><b>{hhmm(times[key])}</b>
        </div>)}
      </div>
      <main className="tv-stage">
        <Stage slides={slides} onCurrent={setShownSlide} ctx={{ info, date: todayIso, weekday, qurbanContact: display.qurbanContact }} fallback={<>
          <img className="tv-slide tv-art" src={slideUrl} alt="" />
          {phase.id !== 'syuruq' && <div className="tv-caption"><small>{agenda.length ? 'Agenda hari ini' : 'Selamat datang'}</small><strong>{agenda.length ? agenda.join(' · ') : name}</strong></div>}
        </>} />
        <div className="tv-top">
          {shownSlide?.fullscreen && <div className="tv-next">{clockText.slice(0, 5)}</div>}
          <div className="tv-next">Menuju <b>{label(next.key)}</b><span>{hhmmss(next.inSeconds)}</span></div>
          <div className="tv-chip">{status}</div>
        </div>
        {phase.id === 'syuruq' && <div className="tv-syuruq">Waktu syuruq: belum masuk waktu sholat Dhuha ({countdown(phase.endsIn)} lagi)</div>}
      </main>
      <Ticker items={slides.length && agenda.length ? [{ label: 'Agenda hari ini', text: agenda.join(' · ') }, ...tickerItems] : tickerItems} fallback={address || name} secondsPer100={display.tickerSeconds} />
    </div>
    <PhaseScreen phase={phase} label={label(phase.prayer)} imam={values.imam} clock={clockText} display={display} />
    {sound.blocked && <div className="tv-sound" role="status">Suara diblokir browser TV · tekan tombol remote atau sentuh layar sekali, atau izinkan suara otomatis di aplikasi kiosk</div>}
    {test && !PREVIEW && <div className="tv-test">Uji tampilan · {TEST_SECONDS - Math.min(TEST_SECONDS, Math.floor((deviceMs - test.startedMs) / 1000))} detik</div>}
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
