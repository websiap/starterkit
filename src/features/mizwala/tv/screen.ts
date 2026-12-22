// What the TV page knows about its screen: the clock, the snapshot sync with pairing and the socket, and, in preview
// mode, the content an admin page sends instead.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ScreenState, Snapshot } from '../contract'
import { EMPTY_AUDIO } from '../lib/audio'
import { EMPTY_INFO, type ScreenInfo } from '../lib/info'
import type { PhaseId } from '../lib/phases'
import type { ScreenSlide } from '../lib/slides'
import type { TickerItem } from '../lib/ticker'
import { advanceClock, parseClockState, readClock, syncClock, type ClockState } from './clock'
import { cacheMedia, pruneMedia } from './media-cache'
import { fetchScreenState, fetchSnapshot, loadSnapshot, requestCode, saveSnapshot, type Stored } from './sync'
import { newerEntry } from './update'

// `/tv?preview`: the admin's Tampilan and Fase ibadah pages show this page in a frame and send it unsaved settings.
// It neither syncs, pairs, nor registers the worker.
export const PREVIEW = new URLSearchParams(location.search).has('preview')
const CLOCK_KEY = 'mizwala.clock'
const SYNC_EVERY_MS = 5 * 60_000
const SAVE_EVERY_MS = 60_000
const PAIR_POLL_MS = 3_000
const PING_EVERY_MS = 50_000
export const TEST_SECONDS = 30

export type Paired = 'unknown' | 'yes' | 'no'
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
export async function registerWorker() {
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

/** The device's clock, ticking every second, corrected by the server's when online and checked against the last good time. */
export function useClock() {
  const [clock, setClock] = useState<ClockState | null>(() => PREVIEW ? null : loadClock())
  const [deviceMs, setDeviceMs] = useState(() => Date.now())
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

  return { deviceMs, reading }
}

/** Snapshot sync, pairing, and the socket. `online`: null until the first request ends, then whether the server answers. */
export function useScreen() {
  const [stored, setStored] = useState<Stored | null>(loadSnapshot)
  const [paired, setPaired] = useState<Paired>('unknown')
  const [pending, setPending] = useState<Pending | null>(null)
  const [online, setOnline] = useState<boolean | null>(null)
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

export type PreviewMessage = { type: 'mizwala-preview'; settings: Record<string, unknown>; ticker: TickerItem[]; slides?: ScreenSlide[]; info?: ScreenInfo; phase: PhaseId | null; near?: boolean }

/** In preview mode: the content the admin page sends (same origin only), and since when its phase or `near` shows. */
export function usePreview() {
  const [preview, setPreview] = useState<{ content: Snapshot; phase: PhaseId | null; near: boolean; startedMs: number } | null>(null)
  useEffect(() => {
    if (!PREVIEW) return
    const receive = (event: MessageEvent) => {
      const data = event.data as Partial<PreviewMessage> | null
      if (event.origin !== location.origin || data?.type !== 'mizwala-preview' || !data.settings) return
      setPreview(previous => ({
        content: { settings: data.settings!, monthStarts: [], agenda: [], schedule: [], ticker: data.ticker ?? [], slides: data.slides ?? [], media: [], info: data.info ?? EMPTY_INFO, audio: EMPTY_AUDIO },
        phase: data.phase ?? null,
        near: data.near === true,
        startedMs: previous && previous.phase === (data.phase ?? null) && previous.near === (data.near === true) ? previous.startedMs : Date.now(),
      }))
    }
    window.addEventListener('message', receive)
    window.parent.postMessage({ type: 'mizwala-preview-ready' }, location.origin)
    return () => window.removeEventListener('message', receive)
  }, [])
  return preview
}
